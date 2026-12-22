/**
 * Questions worth asking right now, from what is happening in the project: the ones the panel offers,
 * and the ones the "Ask the assistant" buttons ask. The label is short; the text is what is sent.
 */

const quote = (s) => `“${String(s).replace(/\s+/g, " ").trim().slice(0, 200)}”`;

export const askAboutCompile = () => ({ label: "Why doesn't it compile?", text: "My sketch doesn't compile. Explain the error in simple words and give me the corrected code." });
export const askAboutIssue = (issue) => ({ label: `Help with: ${issue.title}`, text: `Explain this problem and how to fix it: ${quote(issue.title)}` });
export const askAboutPart = (name) => ({ label: `What does ${name} do here?`, text: `What does ${name} do in this circuit, and is it wired correctly?` });
export const askAboutCode = ({ file, from, to }) => ({ label: "Explain this code", text: `Explain ${file} ${from === to ? `line ${from}` : `lines ${from} to ${to}`}.` });

/**
 * @param {{
 *   failed?: boolean;                                       // the last compile failed
 *   issues?: Array<{ severity: string, title: string }>;    // wiring and code problems
 *   running?: boolean; selected?: string[];                 // names of the selected parts
 *   parts?: number; code?: boolean; guided?: boolean;
 * }} now
 * @returns {{ urgent: Array<{ label: string, text: string }>, more: Array<{ label: string, text: string }> }}
 *   `urgent`: something is wrong, or picked out; worth offering in the middle of a conversation too
 */
export function questionsFor({ failed = false, issues = [], running = false, selected = [], parts = 0, code = false, guided = false }) {
  const urgent = [];
  if (failed) urgent.push(askAboutCompile());
  const wrong = issues.filter((i) => i.severity === "error" || i.severity === "warning");
  if (wrong.length === 1) urgent.push(askAboutIssue(wrong[0]));
  else if (wrong.length) urgent.push({ label: `Help me fix ${wrong.length} problems`, text: "Go through the problems WireLab found, the most important first, and tell me how to fix each one." });
  if (selected.length === 1) urgent.push(askAboutPart(selected[0]));

  const more = [];
  if (guided) {
    more.push(
      { label: "Give me a hint for this step", text: "Give me a hint for the step I'm on, without the full answer." },
      { label: "What have I missed?", text: "Look at what I've built so far for this step. What is still missing or wrong?" },
      { label: "Why does this step matter?", text: "Explain why the step I'm on matters, and what it teaches me." }
    );
  } else if (!parts) more.push({ label: "Suggest a first project", text: "Suggest three small first projects I could build here, with the parts each one needs." }, { label: "Blink an LED with a button", text: "Add an LED and a push button to my circuit, and write the sketch that lights the LED while the button is pressed." });
  else {
    if (running) more.push({ label: "Is it doing what it should?", text: "The sketch is running. From the readings and the Serial output, is it doing what it should? If not, what's wrong?" });
    more.push({ label: "Explain how this works", text: "Explain how this circuit and its sketch work together, step by step." });
    if (!wrong.length) more.push({ label: "Check my wiring and code", text: "Check my wiring and my code for mistakes. Is there anything the automatic checks can't see?" });
    more.push(code ? { label: "What could I add next?", text: "What could I add to this project next? Give me three ideas, from easy to harder." } : { label: "Write the sketch", text: "Write a sketch for this circuit." });
  }
  return { urgent, more };
}
