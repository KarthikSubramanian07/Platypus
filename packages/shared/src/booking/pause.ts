import { systemClock } from "../clock";
import { decode, updateRow } from "../db/repo";
import type { Business } from "../db/types";
import { emit } from "../events/log";
import type { BookingContext } from "./engine";

/**
 * A PAUSE with a duration ends on its own: whoever is about to route to or contact a business
 * asks here first. Only the owner's own "pause for 2 weeks" carries an end, so a plain PAUSE
 * stays until RESUME.
 */
export function resumeIfPauseElapsed(ctx: BookingContext, business: Business, rail: string | null = business.channel_pref): Business {
  if (business.channel_state !== "paused") return business;
  const clock = ctx.clock ?? systemClock;
  const row = ctx.db
    .prepare("SELECT * FROM events WHERE type = 'business.channel_changed' AND business_id = ? ORDER BY id DESC LIMIT 1")
    .get(business.id) as Record<string, unknown> | undefined;
  const last = row ? decode("events", row)!.payload : {};
  if (last.to !== "paused" || typeof last.resume_at !== "string" || Date.parse(last.resume_at) > clock.now().getTime()) return business;
  const updated = updateRow(ctx.db, "businesses", business.id, { channel_state: "text_enabled", updated_at: clock.now().toISOString() });
  emit(
    ctx.db,
    {
      type: "business.channel_changed",
      actor: "system",
      refs: { business_id: business.id },
      payload: { from: "paused", to: "text_enabled", rail },
      reason: "the owner's pause ran out",
    },
    { clock, ...(ctx.bus ? { bus: ctx.bus } : {}) },
  );
  return updated;
}
