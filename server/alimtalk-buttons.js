'use strict';

// Link buttons under an alimtalk template (web link only). The operator picks where a button goes; the address is
// built here. Kakao approves the address with the wording, so per-person parts are template variables. The scheme must
// be fixed text in the approved address (solapi.com/developers/api/kakao-button), so the variables hold the rest only.

const BUTTON_MAX = 5;
const NAME_MAX = 14;
const URL_MAX = 500;
const TARGET_VARIABLES = { TICKET: '모바일티켓주소', HOME: '참가자홈주소', GUIDE: '행사안내주소' };
const LINK_VARIABLES = new Set(Object.values(TARGET_VARIABLES));
const TICKET_TARGETS = new Set(['TICKET', 'HOME']);

function list(value) {
  return Array.isArray(value) ? value : [];
}

function externalUrl(value) {
  if (value.length > URL_MAX || /[{}\s]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.includes('.') && !url.username && !url.password ? value : null;
  } catch {
    return null;
  }
}

function normalizeButtons(ctx, value) {
  if (!Array.isArray(value)) throw ctx.fail(400, '버튼을 확인하세요', 'buttons');
  if (value.length > BUTTON_MAX) throw ctx.fail(400, `버튼은 ${BUTTON_MAX}개까지 넣을 수 있습니다`, 'buttons');
  return value.map((item) => {
    const name = ctx.clean(item?.name, NAME_MAX + 1).trim();
    if (!name) throw ctx.fail(400, '버튼 이름을 입력하세요', 'buttons');
    if (name.length > NAME_MAX) throw ctx.fail(400, `버튼 이름은 ${NAME_MAX}자까지 쓸 수 있습니다`, 'buttons');
    if (/[{}]/.test(name)) throw ctx.fail(400, '버튼 이름에는 변수를 넣을 수 없습니다', 'buttons');
    const target = ctx.clean(item?.target, 12);
    if (target !== 'URL') {
      if (!Object.hasOwn(TARGET_VARIABLES, target)) throw ctx.fail(400, '버튼을 누르면 열릴 화면을 고르세요', 'buttons');
      return { name, target };
    }
    const url = externalUrl(ctx.clean(item?.url, URL_MAX + 1).trim());
    if (!url) throw ctx.fail(400, '버튼 주소는 https://로 시작하는 전체 주소로 입력하세요', 'buttons');
    return { name, target, url };
  });
}

function buttonLink(button) {
  return button.target === 'URL' ? button.url : `https://{{${TARGET_VARIABLES[button.target]}}}`;
}

/** The product's {{변수}} form of every button address, for the variables a send has to fill. */
function buttonLinkText(buttons) {
  return list(buttons).map(buttonLink).join('\n');
}

function supplierButtons(buttons) {
  return list(buttons).map((button) => {
    const link = buttonLink(button).replace(/\{\{([^{}]*)\}\}/g, '#{$1}');
    return { buttonType: 'WL', buttonName: button.name, linkMo: link, linkPc: link };
  });
}

const buttonsUseTicket = (message) => list(message?.buttons).some((button) => TICKET_TARGETS.has(button?.target));
const buttonsUseOrigin = (message) => list(message?.buttons).some((button) => Object.hasOwn(TARGET_VARIABLES, button?.target));

// Values for one recipient. Built only while a dispatch is in flight: two of them carry the ticket bearer.
function buttonVariables({ origin, slug, ticket }) {
  if (!origin || !origin.startsWith('https://') || !slug) return {};
  const base = `${origin.slice('https://'.length)}/event/${encodeURIComponent(slug)}`;
  const bearer = ticket ? `?ticket=${encodeURIComponent(ticket)}` : null;
  return {
    [TARGET_VARIABLES.GUIDE]: base,
    ...(bearer ? { [TARGET_VARIABLES.TICKET]: `${base}/ticket${bearer}`, [TARGET_VARIABLES.HOME]: `${base}/home${bearer}` } : {}),
  };
}

module.exports = { LINK_VARIABLES, normalizeButtons, buttonLinkText, supplierButtons, buttonsUseTicket, buttonsUseOrigin, buttonVariables };
