// One line per read failure, appended for the whole repo. The workflow keeps going.
// The notes folder of the session (history/{session}/notes) is the place a miss is recorded. The line is the error text, the step, and the node.
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { notesDir } from './workspace.mjs';

export function noteReadError({ step, node, fileKey, error }) {
  const file = join(notesDir(), 'read-errors.md'); // the notes folder of the session (history/notes when no session)
  const when = new Date().toISOString();
  const where = [fileKey, node].filter(Boolean).join(' ');
  appendFileSync(file, `- ${when} \`${step}\` ${where}: ${String(error).replace(/\s+/g, ' ')}\n`);
}
