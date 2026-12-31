'use strict';

// Alimtalk wording Kakao approved once is approved for the channel, not for one event. Every event of the same
// organization lists the approved ones; an event stores its own copy (version 0) the first time it uses or switches
// one, like the basic messages in apps/web/lib/basic-templates.cjs. Only wording this product had reviewed is shared:
// a template id typed in by hand says nothing about the buttons it was approved with.

const { channelMoved } = require('./alimtalk-review');

const rowsOf = (value) => (Array.isArray(value) ? value : []);

function sharedRecord(template) {
  return {
    id: template.id, name: template.name, channel: 'ALIMTALK', body: template.body,
    solapiTemplateId: template.solapiTemplateId, ...(template.kakaoChannel ? { kakaoChannel: template.kakaoChannel } : {}),
    description: typeof template.description === 'string' ? template.description : '',
    category: template.category, buttons: rowsOf(template.buttons), review: template.review,
    version: 0, archived: false,
  };
}

/** Approved wording from the organization's other events that this event does not have yet. `channel` = the connected one. */
async function approvedElsewhere(db, eventId, stored, channel) {
  const result = await db.query(
    `SELECT t AS template
       FROM events me JOIN events e ON e.org_id = me.org_id AND e.id <> me.id
       JOIN event_workspaces w ON w.event_id = e.id
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(w.payload->'templates') = 'array' THEN w.payload->'templates' ELSE '[]'::jsonb END) t
      WHERE me.id = $1 AND t->>'channel' = 'ALIMTALK' AND t->'review'->>'status' = 'APPROVED'
        AND COALESCE(t->>'solapiTemplateId', '') <> ''
      ORDER BY e.created_at, e.id`,
    [String(eventId)]
  );
  const ids = new Set(rowsOf(stored).map((item) => item?.id));
  const approved = new Set(rowsOf(stored).map((item) => item?.solapiTemplateId).filter(Boolean));
  // A wording that an approved change took the place of is no longer offered to other events.
  const replaced = new Set(result.rows.map(({ template }) => template.replaces).filter(Boolean));
  const shared = [];
  for (const { template } of result.rows) {
    if (replaced.has(template.id) || ids.has(template.id) || approved.has(template.solapiTemplateId) || channelMoved(template, channel)) continue;
    ids.add(template.id);
    approved.add(template.solapiTemplateId);
    shared.push(sharedRecord(template));
  }
  return shared;
}

/** Stores this event's copy of a shared template the running command names. Rolled back with a refused command. */
async function adoptApprovedTemplate(ctx, rawId) {
  const id = ctx.clean(rawId, 120);
  const stored = rowsOf(ctx.workspace.templates);
  if (!id || stored.some((item) => item?.id === id)) return;
  const shared = (await approvedElsewhere(ctx.client, ctx.event.id, stored, ctx.messaging?.alimtalkChannel)).find((item) => item.id === id);
  if (shared) ctx.workspace.templates = [...stored, structuredClone(shared)];
}

module.exports = { approvedElsewhere, adoptApprovedTemplate };
