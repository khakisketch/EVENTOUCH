'use strict';

// The activity log is the longest part of an event: one line for every press, 2.5 MB after 1,000 people pressed ten times.
// Phones, venue screens and most console reads never show it, so they leave it in the database.
const WITHOUT_LOG = "CASE WHEN jsonb_typeof(w.payload) = 'object' THEN w.payload - 'audit' ELSE w.payload END";

// The console shows the newest lines of all events together (ACTIVITY_MAX_ROWS in OperationsPanels.tsx), so no event needs
// to send more than that. A log that is not a list stays as it is: the reader must be able to tell.
const RECENT_LOG_LINES = 20;
const WITH_RECENT_LOG = `CASE WHEN jsonb_typeof(w.payload->'audit') = 'array'
  THEN jsonb_set(w.payload, '{audit}', jsonb_path_query_array(w.payload, '$.audit[0 to ${RECENT_LOG_LINES - 1}]')) ELSE w.payload END`;

module.exports = { WITHOUT_LOG, WITH_RECENT_LOG, RECENT_LOG_LINES };
