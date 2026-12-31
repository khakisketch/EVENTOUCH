'use strict';

// 참가자 공지사항(owner 2026-12-30): 넘겨 보는 스토리를 없애고 공지 하나를 블록 하나로 위에서 아래로 쌓는다.
// 제목과 내용의 [이름]은 보는 사람의 이름으로 바뀐다. 누가 보는지 모르는 곳(티켓 없는 휴대폰, TV)에서는 「참가자」다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EVENT, loadWebModule, readWeb } = require('./helpers/web-module.cjs');
const { renderComponent } = require('./helpers/render-web-component.cjs');

const { leadPicture, richPlainText } = loadWebModule('lib/rich-text.ts');
const { NAME_SLOT, withReaderName } = loadWebModule('lib/notice-name.ts');
const home = loadWebModule('app/event/[slug]/home/home-notices.ts', { react: {} });

const blocks = (notices, readerName = '') => [...renderComponent('../event/[slug]/home/NoticeBlocks', { notices, readerName, imageSrc: (id) => `/files/${id}` }).querySelectorAll('[data-notice-blocks] > li')];
const words = (node) => node.textContent.replace(/\s+/g, ' ').trim();

test('공지는 몇 개든 모두 한 화면에 쌓이고, 고정한 것이 먼저이고 나머지는 받은 차례 그대로다', () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ id: `n${i}`, title: `공지 ${i}`, body: `내용 ${i}`, pinned: i === 5 }));
  const shown = blocks(many);
  assert.equal(shown.length, 14, '예전 스토리의 10개 한도가 없다');
  assert.deepEqual(shown.slice(0, 3).map((li) => li.querySelector('h2').textContent), ['공지 5', '공지 0', '공지 1']);
  assert.equal(shown[0].querySelector('b').textContent, '고정');
  assert.equal(shown[1].querySelector('b'), null);
  assert.equal(shown[0].closest('ul').querySelector('button'), null, '넘기거나 펼치는 단추가 없다: 다 보인다');
});

test('사진 한 장은 블록 맨 위에, 여러 장은 글 사이의 제자리에 놓는다', () => {
  const [one] = blocks([{ id: 'a', title: '점심', body: '4층으로 오세요.\n\n![약도](file:map_1)\n\n1시까지입니다.' }]);
  assert.equal(one.firstElementChild.tagName, 'IMG');
  assert.deepEqual([one.firstElementChild.getAttribute('src'), one.firstElementChild.getAttribute('alt')], ['/files/map_1', '약도']);
  assert.equal(one.querySelectorAll('img').length, 1, '위로 올린 사진을 글 안에 또 그리지 않는다');
  assert.equal(words(one), '점심4층으로 오세요.1시까지입니다.');
  const [two] = blocks([{ id: 'b', title: '길', body: '첫째\n\n![가](file:a)\n\n둘째\n\n![나](file:b)' }]);
  assert.notEqual(two.firstElementChild.tagName, 'IMG');
  assert.deepEqual([...two.querySelectorAll('img')].map((img) => img.getAttribute('src')), ['/files/a', '/files/b']);

  assert.deepEqual(leadPicture('![가](file:a)\n\n글\n\n![나](file:b)'), { picture: { fileId: 'a', alt: '가' }, rest: '글\n\n![나](file:b)' }, '사진으로 시작하면 그 사진만 올린다');
  assert.deepEqual(leadPicture('- 하나\n- ![가](file:a)\n- 둘'), { picture: { fileId: 'a', alt: '가' }, rest: '- 하나\n\n- 둘' }, '사진만 있던 점은 같이 없어진다');
  assert.deepEqual(leadPicture('![가](file:a)'), { picture: { fileId: 'a', alt: '가' }, rest: '' });
  for (const body of ['글만', '\\![글자](file:a)', '![밖](https://evil.example/x.png)']) assert.deepEqual(leadPicture(body), { picture: null, rest: body }, body);
  // 사진뿐인 공지는 제목만 남는다: 빈 글 상자를 그리지 않는다.
  assert.equal(blocks([{ id: 'c', title: '사진', body: '![가](file:a)' }])[0].querySelector('p'), null);
});

test('사진을 자르지 않는다', () => {
  const css = readWeb('app/event/[slug]/home/notice-blocks.module.css');
  assert.match(css, /\.photo \{\s*display: block;\s*width: 100%;\s*height: auto;\s*\}/);
  assert.doesNotMatch(css, /object-fit|max-height|aspect-ratio|line-clamp/);
});

test('[이름]은 제목과 내용에서 보는 사람의 이름이 된다', () => {
  // 편집기는 대괄호를 \[이름\]으로 적어 저장한다. 굵게 쓴 자리에서도 같다.
  const notice = { id: 'a', title: '[이름]님, 점심 식사 안내', body: '**\\[이름\\]**님의 자리는 4층입니다. \\[이름\\]님 어서 오세요.' };
  assert.equal(words(blocks([notice], '김하늘')[0]), '김하늘님, 점심 식사 안내김하늘님의 자리는 4층입니다. 김하늘님 어서 오세요.');
  assert.equal(blocks([notice], '김하늘')[0].querySelector('strong').textContent, '김하늘');
  assert.equal(words(blocks([notice], '  ')[0]), '참가자님, 점심 식사 안내참가자님의 자리는 4층입니다. 참가자님 어서 오세요.');
  assert.equal(withReaderName(`${NAME_SLOT}·${NAME_SLOT}`, '$& 이름'), '$& 이름·$& 이름');
});

test('링크로 건 글자에 [이름]이 들어 있어도 링크는 그대로 눌리고, TV는 글자만 보인다', () => {
  // 편집기는 링크 글자의 대괄호도 \[이름\]으로 적어 저장한다.
  const body = '[\\[이름\\]님 좌석 보기](https://example.com/a)에서 보세요.';
  const [li] = blocks([{ id: 'a', title: '자리 안내', body }], '김하늘');
  assert.deepEqual([...li.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href')]), [['김하늘님 좌석 보기', 'https://example.com/a']]);
  assert.equal(li.querySelector('p').textContent, '김하늘님 좌석 보기에서 보세요.');
  assert.equal(withReaderName(richPlainText(body)), '참가자님 좌석 보기에서 보세요.');
});

test('이름에 무엇이 들어 있어도 글자일 뿐이다: 서식·링크·태그가 되지 않는다', () => {
  const name = '**굵게** [눌러](https://evil.example) <img src=x onerror=alert(1)> ![x](file:secret)';
  const [li] = blocks([{ id: 'a', title: '[이름]님', body: '\\[이름\\]님' }], name);
  assert.equal(li.querySelectorAll('strong, a, img, script').length, 0);
  assert.equal(li.querySelector('h2').textContent, `${name}님`);
  assert.equal(li.querySelector('p').textContent, `${name}님`);
});

test('TV는 여럿이 보므로 이름 대신 「참가자」이고, 콘솔은 [이름]을 넣는 버튼을 제목과 내용에 모두 둔다', () => {
  const board = readWeb('app/screen/[slug]/DisplayBoard.tsx');
  assert.match(board, /const words = withReaderName\(richPlainText\(notice\.body\)\);/);
  assert.match(board, /title: withReaderName\(notice\.title\),/);
  assert.equal(withReaderName(richPlainText('\\[이름\\]님 어서 오세요')), '참가자님 어서 오세요');
  const flow = readWeb(`${EVENT}/notices/NoticeFlow.tsx`);
  assert.equal((flow.match(/<NameChip /g) ?? []).length, 2);
  assert.equal((flow.match(/<TitleField /g) ?? []).length, 2, '새로 쓸 때와 고칠 때');
  assert.equal((flow.match(/<StepInput /g) ?? []).length, 1, '이름 버튼이 없는 제목 칸은 없다');
});

test('편집기가 &, <, >를 바꿔 적어 저장해도 참가자와 TV는 쓴 글자를 본다', () => {
  assert.equal(words(blocks([{ id: 'a', title: 'Q&A', body: 'Q&amp;A 1시 &lt;4층&gt; **R&amp;D**' }])[0]), 'Q&AQ&A 1시 <4층> R&D');
  assert.equal(richPlainText('Q&amp;A \\* &lt;4층&gt;'), 'Q&A * <4층>');
  // 한 번만 되돌린다: 「&lt;」라는 글자를 쓴 사람은 그 글자를 본다.
  assert.equal(richPlainText('&amp;lt;'), '&lt;');
});

test('언제 올렸는지 말한다', () => {
  const now = Date.parse('2027-01-07T12:00:00+09:00');
  const ago = (minutes) => home.postedAgo(new Date(now - minutes * 60000).toISOString(), now);
  assert.deepEqual([ago(0), ago(-3), ago(1), ago(59), ago(60), ago(23 * 60 + 59), ago(24 * 60), ago(48 * 60)], ['방금', '방금', '1분 전', '59분 전', '1시간 전', '23시간 전', '어제', '1월 5일']);
  assert.equal(home.postedAgo('이상한 값', now), '');
  assert.equal(home.postedAgo(undefined, now), '');
});

test('「새 소식」은 이 탭에서 아직 열어 보지 않은 공지의 수이고, 고친 공지는 다시 새 소식이다', () => {
  const store = new Map();
  global.window = { sessionStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => { store.set(key, value); } } };
  try {
    const seen = () => new Set(JSON.parse(store.get('eventouch.notice-seen.demo') ?? '[]'));
    const notice = { id: 'a', title: '가', body: '', at: '2027-01-07T01:00:00Z' };
    home.rememberNotices('demo', [notice, { id: 'b', title: '나', body: '', at: '' }]);
    home.rememberNotices('demo', [notice]);
    assert.equal(seen().size, 2, '같은 공지를 두 번 적지 않는다');
    assert.ok(seen().has(home.noticeMark(notice)));
    assert.ok(!seen().has(home.noticeMark({ ...notice, at: '2027-01-07T02:00:00Z' })), '고치면 다시 새 소식');
    home.rememberNotices('demo', Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, title: '', body: '' })));
    assert.equal(seen().size, 200, '끝없이 쌓이지 않는다');
  } finally { delete global.window; }
});
