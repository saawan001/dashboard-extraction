import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, StrictMode } from 'react';
import { createServer } from 'vite';

test('single-page public upload and editable dashboard workflow', async t => {
  const browser = new Window({ url: 'http://127.0.0.1:5173/' });
  t.after(() => browser.happyDOM.close());
  browser.document.body.innerHTML = '<div id="app"></div>';
  for (const name of ['window', 'document', 'navigator', 'localStorage']) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? browser : browser[name],
    });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name));
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  t.after(() => delete globalThis.IS_REACT_ACT_ENVIRONMENT);

  const vite = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' });
  try {
    const { createRoot } = await import('react-dom/client');
    const { App } = await vite.ssrLoadModule('/src/app.tsx');
    const { EditableDashboard } = await vite.ssrLoadModule('/src/editable-dashboard.tsx');
    const container = browser.document.getElementById('app');
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(StrictMode, null, createElement(App)));
      });
      assert.match(container.textContent, /Upload a PDF\. Get an editable dashboard\./);
      assert.ok(container.querySelector('input[type="file"]'));
      assert.equal(container.querySelector('a[href="#/login"]'), null);

      const facts = [
        { kind: 'milestone', label: 'Pay AWS invoice', quote: 'Pay AWS invoice', source: 's1', due: '2026-12-18', status: 'Pending', owner: 'Finance', priority: '', value: '' },
        { kind: 'milestone', label: 'Complete Ingram onboarding', quote: 'Complete Ingram onboarding', source: 's1', due: '2027-01-08', status: 'Completed', owner: 'Alliances', priority: '', value: '' },
      ];
      const doc = {
        id: 'aws-doc',
        filename: 'seasia-aws-roadmap.pdf',
        extension: 'pdf',
        size: 120000,
        status: 'Completed',
        created: 0,
        permission: 'owner',
        sources: [{ id: 's1', label: 'Page 1', text: 'Seasia AWS partnership roadmap' }],
        extraction: {
          title: 'Seasia AWS partnership roadmap',
          category: 'AWS Partnership & Certifications',
          summary: 'Seasia is now an AWS Select Tier partner.',
          summary_sources: ['s1'],
          mode: 'source extraction',
          recommendations: [],
          warnings: [],
          facts,
        },
        dashboard: {
          widgets: [
            { type: 'metrics', title: 'Key metrics', items: [{ kind: 'metric', label: 'Launched Opportunities', value: '3', source: 's1', quote: '3', owner: '', due: '', priority: '', status: '' }] },
            { type: 'table', title: 'Certifications', columns: ['Certification', 'Level', 'Status'], rows: [['Solutions Architect', 'Professional', 'Active'], ['Cloud Practitioner', 'Foundational', 'Pending']] },
            { type: 'timeline', title: 'Timeline & deadlines', items: facts },
          ],
        },
      };

      await act(async () => {
        root.render(createElement(EditableDashboard, { initialDoc: doc, onReset: () => {} }));
      });
      assert.match(container.textContent, /AWS Partnership & Certifications dashboard/);
      assert.match(container.textContent, /Certification status & progress/);
      assert.match(container.textContent, /50% completed \(1 of 2\)/);

      const editBtn = [...container.querySelectorAll('button')].find(b => b.textContent.includes('Edit dashboard'));
      assert.ok(editBtn);
      await act(async () => editBtn.click());

      const statusInputs = [...container.querySelectorAll('input[aria-label="Status"]')];
      assert.equal(statusInputs.length, 2);
      await act(async () => {
        Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value').set.call(statusInputs[0], 'Completed');
        statusInputs[0].dispatchEvent(new browser.Event('input', { bubbles: true }));
      });
      assert.match(container.textContent, /100% completed \(2 of 2\)/);
    } finally {
      await act(async () => root.unmount());
    }
  } finally {
    await vite.close();
  }
});
