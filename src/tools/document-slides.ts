import PptxGenJS from 'pptxgenjs';
import { type DocSection, type DocStyle, type DocumentRenderer, cellText, readableInk, surfaceTint, wrapText } from './document-design.js';

/** Slide writing is a large dependency, so it lives in its own module and loads
 * only when a task asks for a deck. */
export async function createSlides(title: string, subtitle: string, sections: DocSection[], style: DocStyle, renderer: DocumentRenderer) {
  const Pptx = PptxGenJS as unknown as typeof PptxGenJS.default,
    pptx = new Pptx();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = title;
  pptx.subject = subtitle;
  pptx.author = 'Agent Gitu';
  pptx.theme = { headFontFace: style.font, bodyFontFace: style.font };
  pptx.defineSlideMaster({
    title: 'GITU',
    background: { color: style.background },
    objects: [
      { rect: { x: 0, y: 0, w: 13.333, h: 0.09, fill: { color: style.accent }, line: { color: style.accent } } },
      { text: { text: title, options: { x: 0.65, y: 7.04, w: 10.9, h: 0.2, fontFace: style.font, fontSize: 9, color: '667085', margin: 0 } } },
    ],
    ...(style.footer ? { slideNumber: { x: 12, y: 7.02, w: 0.6, h: 0.25, fontFace: style.font, fontSize: 10, color: '667085' } } : {}),
  });
  for (const section of sections) {
    const body = [section.body, ...section.bullets.map((item) => '• ' + item)].filter(Boolean).join('\n\n'),
      width = section.image ? 7.1 : 12,
      lines = wrapText(body, section.image ? 48 : 82),
      hasText = body.trim().length > 0;
    const chunks = hasText
      ? Array.from({ length: Math.ceil(lines.length / 12) }, (_, index) => lines.slice(index * 12, index * 12 + 12))
      : section.table && !section.image
        ? []
        : [[]];
    for (const [chunkIndex, chunk] of chunks.entries()) {
      const slide = pptx.addSlide('GITU');
      if (section.icon) slide.addImage({ data: 'image/png;base64,' + (await renderer.icon(section.icon, style.accent)).toString('base64'), x: 0.65, y: 0.5, w: 0.35, h: 0.35 });
      slide.addText(section.heading || title, {
        x: section.icon ? 1.15 : 0.65,
        y: 0.45,
        w: section.icon ? 11.5 : 12,
        h: 0.8,
        fontFace: style.font,
        fontSize: Math.min(36, style.headingSize + 10),
        bold: true,
        color: style.heading,
        margin: 0,
        fit: 'shrink',
      });
      if (chunk.length)
        slide.addText(chunk.join('\n'), {
          x: 0.7,
          y: 1.55,
          w: width,
          h: 4.85,
          fontFace: style.font,
          fontSize: 22,
          color: style.text,
          breakLine: false,
          valign: 'top',
          margin: 0,
          fit: 'shrink',
        });
      if (section.image && chunkIndex === 0) {
        const image = section.image,
          scale = Math.min(4 / image.width, 4 / image.height);
        slide.addImage({ data: 'image/' + image.type + ';base64,' + image.data.toString('base64'), x: 8.55, y: 1.7, w: image.width * scale, h: image.height * scale });
        if (image.caption) slide.addText(image.caption, { x: 8.55, y: 5.9, w: 4, h: 0.7, fontSize: 10, color: '667085', margin: 0, fit: 'shrink' });
      }
    }
    if (section.table) {
      const slide = pptx.addSlide('GITU');
      slide.addText(section.heading || title, { x: 0.65, y: 0.45, w: 12, h: 0.8, fontSize: 28, bold: true, color: style.heading, margin: 0 });
      slide.addTable(
        [
          section.table.headers.map((text) => ({ text, options: { bold: true, color: readableInk(style.accent), fill: { color: style.accent } } })),
          ...section.table.rows.map((row, index) =>
            row.map((value) => ({ text: cellText(value), options: { fill: { color: index % 2 ? surfaceTint(style) : style.background }, color: style.text } })),
          ),
        ],
        {
          x: 0.65,
          y: 1.55,
          w: 12,
          fontFace: style.font,
          fontSize: 14,
          border: { type: 'solid', pt: 0.5, color: 'D9D9D9' },
          margin: 0.1,
          autoPage: true,
          autoPageRepeatHeader: true,
          autoPageSlideStartY: 1.55,
          autoPageHeaderRows: 1,
        },
      );
    }
  }
  return new Uint8Array((await pptx.write({ outputType: 'uint8array', compression: true })) as Uint8Array);
}
