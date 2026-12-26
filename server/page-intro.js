'use strict';

// Until 2026-12-25 a new event stored this sentence as its 행사 소개, so attendees read a text nobody had written.
const LEGACY_DEFAULT_TAGLINE = '행사 안내를 확인하세요.';

/** The 행사 소개 an organizer entered; the sentence older events were created with counts as none. */
function enteredTagline(branding) {
  const value = branding && typeof branding === 'object' ? branding.tagline : '';
  return typeof value === 'string' && value !== LEGACY_DEFAULT_TAGLINE ? value : '';
}

module.exports = { enteredTagline };
