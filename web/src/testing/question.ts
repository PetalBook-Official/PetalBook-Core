// The app's own question before something is lost (components/ui/question), as a person sees and answers it.
import { expect } from 'vitest'
import { click, settle } from './harness'

export const question = () => document.querySelector<HTMLElement>('[data-question]:not([data-closed])')
export const answerButton = (what: 'keep' | 'discard') =>
  question()!.querySelector<HTMLButtonElement>(`[data-answer="${what}"]`)!

export async function asked(q: { title: string }) {
  await settle(() => question() !== null, `the question: ${q.title}`)
  expect(document.querySelectorAll('[data-question]:not([data-closed])')).toHaveLength(1)
  expect(question()!.querySelector('[data-slot="alert-dialog-title"]')!.textContent).toBe(q.title)
}

export async function answer(q: { title: string }, what: 'keep' | 'discard') {
  await asked(q)
  await click(answerButton(what))
  await settle(() => document.querySelector('[data-question]') === null, 'the question to go')
}
