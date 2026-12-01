'use client';

import JSZip from 'jszip';
import { PDFDocument, PageSizes } from 'pdf-lib';
import type { PromotionRow } from '@/lib/promotions/validation';
import { parseOffer } from '@/lib/promotions/validation';

export type PosterFormat = 'jpg' | 'png' | 'pdf';
const width = 3508;
const height = 2480;

function toDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Unable to read the product image'));
    reader.readAsDataURL(blob);
  });
}

function filename(row: PromotionRow, position: number, extension: PosterFormat) {
  const label = [row.itemCode || row.barcode, row.name, parseOffer(row.price)?.label]
    .filter(Boolean).join('_').replace(/[\u0000-\u001F<>:"/\\|?*]/g, '-').replace(/[. ]+$/g, '').slice(0, 135);
  return String(position + 1).padStart(3, '0') + '_' + label + '.' + extension;
}

async function renderPoster(section: HTMLElement, format: Exclude<PosterFormat, 'pdf'>) {
  const poster = section.cloneNode(true) as HTMLElement;
  // Use the same sized layout as print and scale its inline styles to a 300 DPI A4 canvas.
  poster.style.width = '1122px';
  poster.style.height = '793px';
  poster.style.boxSizing = 'border-box';
  poster.style.backgroundColor = 'white';
  poster.style.fontFamily = 'Arial, sans-serif';
  const picture = poster.querySelector('img');
  if (picture) {
    const source = picture.getAttribute('src') || '';
    const response = await fetch(source, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Unable to load the product image');
    picture.setAttribute('src', await toDataUrl(await response.blob()));
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
    '" viewBox="0 0 1122 793"><foreignObject width="1122" height="793">' +
    new XMLSerializer().serializeToString(poster) + '</foreignObject></svg>';
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The browser could not render the poster');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Unable to encode poster image')),
        format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92);
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function downloadPosters(
  rows: PromotionRow[], format: PosterFormat, onProgress: (label: string) => void,
) {
  if (!rows.length) return;
  const sections = new Map(
    [...document.querySelectorAll<HTMLElement>('[data-poster-row]')].map(element => [element.dataset.posterRow, element]),
  );
  const pdf = format === 'pdf' ? await PDFDocument.create() : null;
  const zip = !pdf && rows.length > 1 ? new JSZip() : null;
  let size = 0;
  for (const [index, row] of rows.entries()) {
    onProgress('Rendering poster ' + (index + 1) + ' of ' + rows.length);
    await new Promise(resolve => setTimeout(resolve, 0));
    const section = sections.get(row.id);
    if (!section) throw new Error('Poster layout unavailable for ' + row.name);
    const blob = await renderPoster(section, format === 'pdf' ? 'jpg' : format);
    const name = filename(row, index, format);
    size += blob.size;
    if (size > 180 * 1024 * 1024) throw new Error('Download exceeds 180 MB. Select fewer rows and try again.');
    if (pdf) {
      const image = await pdf.embedJpg(await blob.arrayBuffer());
      const [short, long] = PageSizes.A4;
      pdf.addPage([long, short]).drawImage(image, { x: 0, y: 0, width: long, height: short });
    } else if (zip) zip.file(name, blob);
    else download(blob, name);
  }
  if (pdf) {
    onProgress('Preparing PDF');
    const bytes = await pdf.save();
    download(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
      rows.length === 1 ? filename(rows[0], 0, 'pdf') : 'Mieszko_Promotion_Posters.pdf');
  }
  if (zip) {
    const blob = await zip.generateAsync({ type: 'blob', streamFiles: true, compression: 'STORE' }, metadata => {
      onProgress('Preparing ZIP · ' + Math.floor(metadata.percent) + '%');
    });
    download(blob, 'Mieszko_Promotion_Posters_' + format.toUpperCase() + '.zip');
  }
}
