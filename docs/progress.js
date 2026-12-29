// Shows how long Claude has been working and what it is really doing, from the steps in its reply.
const jobs = new Map(), QUIET = 60000;
let timer = null, last = null;
export const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** The step in plain words, or null when this part of the reply says nothing new. */
export function stepOf(event, seen) {
  if (event?.type === 'note') return event.text;
  if (event?.type !== 'content_block_start') return null;
  const b = event.content_block || {};
  if (b.type === 'server_tool_use' && b.name === 'web_search') return `Searching the web (search ${++seen.searches})`;
  if (b.type === 'server_tool_use' && b.name === 'web_fetch') return 'Opening the price page';
  if (b.type === 'server_tool_use' || /_tool_result$/.test(b.type)) return 'Reading what it found';
  return { thinking: 'Thinking it through', redacted_thinking: 'Thinking it through', text: 'Writing up the answer' }[b.type] || null;
}
export const statusText = (j, now = Date.now()) => now - j.heard > QUIET ? `No news from Claude for ${clock(now - j.heard)}. It may still be working` : j.step;

function paint() {
  const now = Date.now();
  for (const e of document.querySelectorAll('[data-job]')) {
    const j = jobs.get(e.dataset.job); if (!j) continue;
    const [step, time] = e.children, t = statusText(j, now);
    // The step is read aloud when it changes. The clock is not, or it would talk every second.
    const heard = j.step + (now - j.heard > QUIET); if (step.dataset.is !== heard) { step.dataset.is = heard; step.textContent = t; } else if (now - j.heard > QUIET) step.textContent = t;
    time.textContent = clock(now - j.since);
  }
  const bar = document.getElementById('jobs'), l = [...jobs.values()], text = l.length === 1 ? `${l[0].label}. ${statusText(l[0], now)}` : l.length ? `Claude is working on ${l.length} things` : last && now - last.at < 6000 ? last.text : '';
  bar.hidden = !text; document.body.classList.toggle('busy', !!text);
  if (text) { bar.children[0].textContent = text; bar.children[1].textContent = l.length ? clock(now - Math.min(...l.map(j => j.since))) : ''; bar.classList.toggle('done', !l.length); }
  if (!text) { clearInterval(timer); timer = null; }
}
/** Run some work with a visible clock. `work` gets a function to call with each part of Claude's reply. */
export async function track(id, label, what, work) {
  const now = Date.now(), j = { label, step: 'Starting', since: now, heard: now }, seen = { searches: 0 }; jobs.set(id, j);
  timer ||= setInterval(paint, 1000); paint();
  try {
    const out = await work(e => { j.heard = Date.now(); const s = stepOf(e, seen); if (s && s !== j.step) { j.step = s; paint(); } });
    last = { at: Date.now(), text: `${what} is done` }; return out;
  } catch (e) { last = { at: Date.now(), text: `${what} did not finish. ${e.message}` }; throw e; }
  finally { jobs.delete(id); paint(); }
}
/** The clock for one job, to place beside its waiting message. */
export function ticker(h, id) {
  const j = jobs.get(id); if (!j) return null;
  return h('p', { class: 'ticker', 'data-job': id }, h('span', { role: 'status' }, statusText(j)), h('b', { 'aria-hidden': 'true' }, clock(Date.now() - j.since)));
}
