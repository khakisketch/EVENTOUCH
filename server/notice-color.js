'use strict';

// A notice may carry its own card color and text color (owner 2026-12-14: "색깔과 텍스트 색깔도 바꾸고 싶어",
// free choice). Both are optional "#rrggbb" values; null means the event's own color / an ink picked to read on it.
// When both are set they must be readable together: the server refuses a pair below 3:1 (WCAG large-text AA; titles are large, so green + white passes), so
// a notice nobody can read never reaches attendees. (apps/web/lib/notice-color.ts mirrors this for the editor.)
const HEX = /^#[0-9a-fA-F]{6}$/;
const MIN_CONTRAST = 3;

function parseNoticeColor(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !HEX.test(value.trim())) return false;
  return value.trim().toLowerCase();
}

function luminance(hex) {
  const channel = (offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

module.exports = { parseNoticeColor, contrastRatio, MIN_CONTRAST };
