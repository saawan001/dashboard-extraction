import { ChevronLeft, ChevronRight, Download, FileText, ScanLine } from 'lucide-react';
import { useEffect, useState } from 'react';
import { documentPath, useRequest } from './api';
import { AnalyticsPanel } from './analytics-ui';
import type { DocumentDetail } from './types';
import { Button, ButtonLink, Empty, LoadError, Skeleton } from './ui';

type Preview = { kind: 'image'; image: Blob; pageCount: number } | { kind: 'text'; content: string; truncated: boolean };
const raster = ['pdf', 'jpg', 'jpeg', 'png'];
const plainText = ['csv', 'txt'];

export function OriginalDocument({ doc }: { doc: DocumentDetail }) {
  const [page, setPage] = useState(1);
  const [imageUrl, setImageUrl] = useState('');
  const [pageCount, setPageCount] = useState(1);
  const path = '/api' + documentPath(doc.id);
  const supported = raster.includes(doc.extension) || plainText.includes(doc.extension);
  const request = useRequest(supported ? doc.id + ':' + page : null, async signal => {
    const image = raster.includes(doc.extension);
    const response = await fetch(path + (image ? '/preview?page=' + page : '/download'), { signal });
    if (!response.ok) throw new Error('The original could not be previewed. You can still download the file.');
    if (image) {
      return { kind: 'image', image: await response.blob(), pageCount: Number(response.headers.get('X-Folio-Page-Count')) || 1 } satisfies Preview;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    const content = new TextDecoder(encoding).decode(bytes.subarray(0, 400_000));
    return { kind: 'text', content, truncated: bytes.length > 400_000 } satisfies Preview;
  });
  const preview = request.data;
  useEffect(() => {
    if (preview?.kind !== 'image') return;
    const url = URL.createObjectURL(preview.image);
    setImageUrl(url);
    setPageCount(preview.pageCount);
    return () => URL.revokeObjectURL(url);
  }, [preview]);

  return <AnalyticsPanel title="Original document" subtitle={doc.filename} icon={<FileText size={17} aria-hidden />}
    actions={<ButtonLink external to={path + '/download'} icon={Download}>Download original</ButtonLink>}>
    {!supported ? <Empty icon={ScanLine} title="Preview unavailable for this file type"
      message="Open the downloaded file in its native application, or use Sources to inspect extracted text." /> :
      request.error ? <LoadError error={request.error} retry={request.reload} /> : <>
        {doc.extension === 'pdf' && pageCount > 1 && <div className="analytics-preview-controls">
          <Button disabled={page <= 1 || request.pending} icon={ChevronLeft} onClick={() => setPage(page - 1)}>Previous</Button>
          <span aria-live="polite">Page {page} of {pageCount}</span>
          <Button disabled={page >= pageCount || request.pending} icon={ChevronRight} onClick={() => setPage(page + 1)}>Next</Button>
        </div>}
        {!preview || request.pending ? <Skeleton /> : preview.kind === 'image' && imageUrl ?
          <div className="analytics-preview-image"><img src={imageUrl} alt={doc.extension === 'pdf' ? 'PDF page ' + page : doc.filename} /></div> :
          preview.kind === 'text' && <div className="analytics-preview-text">
            <pre>{preview.content}</pre>{preview.truncated && <p>Preview shows the beginning of the file. Download the original to see the full contents.</p>}
          </div>}
      </>}
  </AnalyticsPanel>;
}
