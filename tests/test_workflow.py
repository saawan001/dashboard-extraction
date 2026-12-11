import io
import os
import re
import tempfile
import unittest
from urllib.parse import urlsplit

from fastapi.testclient import TestClient

TEST_DIRECTORY = tempfile.TemporaryDirectory()
os.environ["FOLIO_DATA"] = TEST_DIRECTORY.name
os.environ["FOLIO_DEV_LINKS"] = "1"
os.environ["APP_ORIGIN"] = "http://127.0.0.1:8000"
for variable in ("DATABASE_URL", "S3_BUCKET", "SMTP_HOST", "LLM_API_KEY"):
    os.environ.pop(variable, None)

from folio.main import app, auth_buckets
from folio.db import engine
from folio.worker import work_once

HEADERS = {"X-Folio-Client": "1"}
PASSWORD = "Private-Workspace-Password-2026"


def tearDownModule():
    engine.dispose()
    TEST_DIRECTORY.cleanup()


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        auth_buckets.clear()

    def open_client(self):
        client = TestClient(app, base_url=os.environ["APP_ORIGIN"], headers=HEADERS)
        return self.enterContext(client)

    def account(self, client, name):
        email = f"{name}@example.com"
        registration = client.post("/api/auth/register", json={"name": name, "email": email, "password": PASSWORD})
        self.assertEqual(registration.status_code, 201, registration.text)
        pending = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
        self.assertEqual(pending.status_code, 403)
        token = urlsplit(registration.json()["development_link"]).fragment.split("/")[-1]
        verified = client.post("/api/auth/verify", json={"token": token})
        self.assertEqual(verified.status_code, 200, verified.text)
        signed_in = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
        self.assertEqual(signed_in.status_code, 200, signed_in.text)
        return email

    def upload(self, client, name, content):
        result = client.post("/api/documents", files={"file": (name, content)})
        self.assertEqual(result.status_code, 202, result.text)
        return result.json()

    def test_document_processing_isolation_and_sharing(self):
        owner, teammate, guest = self.open_client(), self.open_client(), self.open_client()
        self.account(owner, "owner")
        teammate_email = self.account(teammate, "teammate")
        roadmap_bytes = b"Budget: $12,000\nMilestone: Sign-off due 2027-01-15\nRisk: review depends on sign-off.\n"
        roadmap = self.upload(owner, "Roadmap.txt", roadmap_bytes)
        self.assertTrue(self.upload(owner, "Duplicate.txt", roadmap_bytes)["duplicate"])
        trends = self.upload(owner, "Revenue.csv", b"Period,Revenue\n2024,$12000\n2025,$17000\n")
        self.assertNotEqual(roadmap["id"], trends["id"])
        self.assertTrue(work_once())
        self.assertTrue(work_once())
        first_url = "/api/documents/" + roadmap["id"]
        second_url = "/api/documents/" + trends["id"]
        first = owner.get(first_url).json()
        second = owner.get(second_url).json()
        self.assertEqual(first["status"], "Completed", first)
        self.assertEqual(first["extraction"]["category"], "Project and delivery")
        self.assertEqual(second["extraction"]["category"], "Financial analysis")
        first_types = {widget["type"] for widget in first["dashboard"]["widgets"]}
        second_types = {widget["type"] for widget in second["dashboard"]["widgets"]}
        self.assertTrue({"metrics", "timeline"} <= first_types)
        self.assertEqual(second_types, {"table", "chart"})
        self.assertEqual(next(widget["kind"] for widget in second["dashboard"]["widgets"] if widget["type"] == "chart"), "line")
        self.assertTrue(owner.get(second_url + "/exports/pdf").content.startswith(b"%PDF"))
        self.assertEqual(teammate.get(first_url).status_code, 404)
        self.assertEqual(teammate.get(first_url + "/download").status_code, 404)
        self.assertEqual(teammate.post(first_url + "/chat", json={"question": "What is the budget?"}).status_code, 404)
        answer = owner.post(first_url + "/chat", json={"question": "What is the budget?"}).json()
        self.assertTrue(any("$12,000" in citation["quote"] for citation in answer["citations"]))
        compared = owner.post(first_url + "/chat", json={"question": "Compare the documents.", "compare_id": trends["id"]})
        self.assertEqual({cite["document"] for cite in compared.json()["citations"]}, {"Roadmap.txt", "Revenue.csv"})
        for kind, signature in (("pdf", b"%PDF"), ("xlsx", b"PK"), ("csv", b"\xef\xbb\xbf")):
            response = owner.get(first_url + "/exports/" + kind)
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.content.startswith(signature))
        invitation = owner.post(first_url + "/shares", json={"email": teammate_email, "permission": "editor"})
        self.assertEqual(invitation.status_code, 201)
        self.assertEqual(teammate.get(first_url).json()["permission"], "editor")
        facts = first["extraction"]["facts"]
        bad_facts = [facts[0] | {"value": "$900,000"}]
        self.assertEqual(teammate.patch(first_url + "/extraction", json={"facts": bad_facts, "revision": 1}).status_code, 422)
        partial_value = [facts[0] | {"value": "$12"}]
        self.assertEqual(teammate.patch(first_url + "/extraction", json={"facts": partial_value, "revision": 1}).status_code, 422)
        edited = teammate.patch(first_url + "/extraction", json={"facts": facts[:1], "revision": 1})
        self.assertEqual(edited.json()["revision"], 2)
        self.assertEqual(teammate.post(first_url + "/dashboard").status_code, 200)
        self.assertEqual(owner.get(first_url).json()["extraction"]["facts"], facts[:1])
        self.assertEqual(teammate.patch(first_url + "/extraction", json={"facts": facts, "revision": 1}).status_code, 409)
        grant = owner.post(first_url + "/shares", json={"permission": "viewer"}).json()
        _, _, doc_id, token = urlsplit(grant["url"]).fragment.split("/")
        public = "/api/shared/" + doc_id
        shared = guest.get(public, headers={"X-Folio-Share": token})
        self.assertEqual(shared.status_code, 200)
        self.assertNotIn("text", shared.json()["sources"][0])
        self.assertEqual(owner.delete(first_url + "/shares/" + grant["id"]).status_code, 204)
        self.assertEqual(guest.get(public, headers={"X-Folio-Share": token}).status_code, 404)
        self.assertEqual(owner.post(first_url + "/process").status_code, 202)
        self.assertTrue(work_once())
        self.assertEqual(owner.get(first_url).json()["revision"], 3)
        self.assertEqual(owner.delete(first_url).status_code, 204)
        self.assertEqual(teammate.get(first_url).status_code, 404)
        self.assertEqual(owner.get(second_url).status_code, 200)

    def test_original_formats_and_failed_job(self):
        import pymupdf
        from docx import Document
        from openpyxl import Workbook
        from pptx import Presentation
        from pptx.util import Inches

        client = self.open_client()
        self.account(client, "formats")
        with pymupdf.open() as pdf:
            page = pdf.new_page()
            page.insert_text((72, 72), "Budget: $200")
            pdf.new_page().insert_text((72, 72), "Original page two")
            pdf_content = pdf.tobytes()
        word = Document()
        word.add_heading("Resource plan", 1)
        word.add_paragraph("Capacity: 70%")
        word_content = io.BytesIO()
        word.save(word_content)
        workbook = Workbook()
        workbook.active.append(["Year", "Units"])
        workbook.active.append([2024, 4])
        workbook.active.append([2025, 9])
        excel_content = io.BytesIO()
        workbook.save(excel_content)
        deck = Presentation()
        slide = deck.slides.add_slide(deck.slide_layouts[6])
        shape = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(4), Inches(1))
        shape.text_frame.text = "Budget: $300"
        slides_content = io.BytesIO()
        deck.save(slides_content)
        for name, content in [("Example.pdf", pdf_content), ("Example.docx", word_content.getvalue()),
                              ("Example.xlsx", excel_content.getvalue()), ("Example.pptx", slides_content.getvalue())]:
            doc = self.upload(client, name, content)
            self.assertTrue(work_once())
            doc_url = "/api/documents/" + doc["id"]
            result = client.get(doc_url).json()
            self.assertEqual(result["status"], "Completed", result)
            self.assertTrue(result["sources"])
            if name.endswith(".pdf"):
                preview = client.get(doc_url + "/preview")
                self.assertEqual(preview.headers["content-type"], "image/png", preview.text[:200] if preview.status_code != 200 else "")
                self.assertEqual(preview.headers["x-folio-page-count"], "2")
                next_page = client.get(doc_url + "/preview?page=2")
                self.assertEqual(next_page.status_code, 200)
                self.assertNotEqual(preview.content, next_page.content)
                self.assertEqual(client.get(doc_url + "/preview?page=3").status_code, 404)
        invalid = client.post("/api/documents", files={"file": ("Spoofed.pdf", b"not a PDF")})
        self.assertEqual(invalid.status_code, 422)
        bad = self.upload(client, "Whitespace.txt", b" \n\n")
        self.assertTrue(work_once())
        self.assertEqual(client.get("/api/documents/" + bad["id"]).json()["status"], "Failed")

    def test_reset_revokes_sessions(self):
        client = self.open_client()
        email = self.account(client, "reset")
        self.assertEqual(client.get("/api/me").status_code, 200)
        self.assertEqual(client.get("/api/auth/session").json()["email"], email)
        request = client.post("/api/auth/forgot", json={"email": email})
        token = urlsplit(request.json()["development_link"]).fragment.split("/")[-1]
        response = client.post("/api/auth/reset", json={"token": token, "password": PASSWORD + "new"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(client.get("/api/me").status_code, 401)
        self.assertIsNone(client.get("/api/auth/session").json())
        self.assertEqual(client.post("/api/auth/login", json={"email": email, "password": PASSWORD}).status_code, 401)

    def test_frontend_entry_and_health(self):
        client = self.open_client()
        self.assertEqual(client.get("/api/health").json(), {"status": "ok"})
        session = client.get("/api/auth/session")
        self.assertEqual(session.status_code, 200)
        self.assertIsNone(session.json())
        entry = client.get("/")
        self.assertEqual(entry.status_code, 200, entry.text)
        asset = re.search(r'src="(/assets/[^"]+\.js)"', entry.text)
        stylesheet = re.search(r'href="(/assets/[^"]+\.css)"', entry.text)
        self.assertIsNotNone(asset)
        self.assertIsNotNone(stylesheet)
        self.assertIn('rel="icon"', entry.text)
        self.assertEqual(client.get(asset[1]).status_code, 200)
        self.assertEqual(client.get(stylesheet[1]).status_code, 200)

    def test_chart_export_for_document_composition(self):
        client = self.open_client()
        self.account(client, "charts")
        file = self.upload(client, "Allocation.csv", b"Team,Budget share\nEngineering,70%\nOperations,30%")
        self.assertTrue(work_once())
        url = "/api/documents/" + file["id"]
        doc = client.get(url).json()
        self.assertIn("progress", [widget.get("kind") for widget in doc["dashboard"]["widgets"]])
        self.assertTrue(client.get(url + "/exports/pdf").content.startswith(b"%PDF"))
