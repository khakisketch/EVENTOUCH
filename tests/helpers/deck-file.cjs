'use strict';

// 합성 PPTX 한 벌(960 x 540pt). PowerPoint 없이 부품(XML)만 묶는다: 브라우저 점검이 보고서에 올려 보는 파일이다.

const { strToU8, zipSync } = require('fflate');

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELATION = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPE = 'application/vnd.openxmlformats-officedocument.presentationml';
const emu = (points) => Math.round(points * 12700);

const run = (text, size, bold = false) => `<a:r><a:rPr lang="ko-KR" sz="${size * 100}"${bold ? ' b="1"' : ''}/><a:t>${text}</a:t></a:r>`;
const line = (...runs) => `<a:p>${runs.join('')}</a:p>`;
/** 글머리표가 붙은 줄. */
const bullet = (...runs) => `<a:p><a:pPr marL="${emu(27)}" indent="-${emu(27)}"><a:buChar char="•"/></a:pPr>${runs.join('')}</a:p>`;
const PAGE_NUMBER = '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ko-KR" sz="1200"/><a:t>9</a:t></a:fld>';
/** 글상자. title = 그 쪽의 제목 칸, turn = 돌린 각도. */
const words = (id, [x, y, w, h], body, { title = false, turn = 0 } = {}) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="글 ${id}"/><p:cNvSpPr/><p:nvPr>${title ? '<p:ph type="title"/>' : ''}</p:nvPr></p:nvSpPr>`
  + `<p:spPr><a:xfrm rot="${turn * 60000}"><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`
  + `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${body}</p:txBody></p:sp>`;
const tree = (shapes) => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`;
const relations = (items) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${RELATION}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

/** pages = 쪽마다 { shapes, hidden }. shapes는 words()를 이어 붙인 글. master = 모든 쪽이 함께 쓰는 판(슬라이드 마스터)에 놓인 글. */
function deckFile(pages, { width = 960, height = 540, master = '' } = {}) {
  const parts = {
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/ppt/presentation.xml" ContentType="${TYPE}.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${TYPE}.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${TYPE}.slideLayout+xml"/>`
      + `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${pages.map((_, at) => `<Override PartName="/ppt/slides/slide${at + 1}.xml" ContentType="${TYPE}.slide+xml"/>`).join('')}</Types>`,
    '_rels/.rels': relations([['rId1', 'officeDocument', 'ppt/presentation.xml']]),
    'ppt/presentation.xml': `${XML}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${pages.map((_, at) => `<p:sldId id="${256 + at}" r:id="rId${at + 10}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${emu(width)}" cy="${emu(height)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': relations([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rId2', 'theme', 'theme/theme1.xml'], ...pages.map((_, at) => [`rId${at + 10}`, 'slide', `slides/slide${at + 1}.xml`])]),
    'ppt/slideMasters/slideMaster1.xml': `${XML}<p:sldMaster ${NS}>${tree(master)}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': relations([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]),
    'ppt/slideLayouts/slideLayout1.xml': `${XML}<p:sldLayout ${NS} type="blank">${tree('')}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': relations([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
    'ppt/theme/theme1.xml': `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="합성"><a:themeElements><a:clrScheme name="합성">${[['dk1', '262626'], ['lt1', 'FFFFFF'], ['dk2', '1B2B4B'], ['lt2', 'F3F5F9'], ...[1, 2, 3, 4, 5, 6].map((at) => [`accent${at}`, '1B2B4B']), ['hlink', '1F5FA8'], ['folHlink', '1F5FA8']].map(([name, color]) => `<a:${name}><a:srgbClr val="${color}"/></a:${name}>`).join('')}</a:clrScheme>`
      + '<a:fontScheme name="합성"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="합성"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst/></a:fmtScheme></a:themeElements></a:theme>',
  };
  for (const [at, { shapes, hidden }] of pages.entries()) {
    parts[`ppt/slides/slide${at + 1}.xml`] = `${XML}<p:sld ${NS}${hidden ? ' show="0"' : ''}>${tree(shapes)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    parts[`ppt/slides/_rels/slide${at + 1}.xml.rels`] = relations([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']]);
  }
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([name, body]) => [name, strToU8(body)]))));
}

module.exports = { PAGE_NUMBER, bullet, deckFile, line, run, words };
