import { describe, expect, it } from 'vitest';
import { sharedPollDraft } from '../src/utils/sharedDraft';

describe('sharedPollDraft', () => {
  it('uses the shared title as the question and keeps text and link as context', () => {
    expect(sharedPollDraft({ title: 'Council votes on bike lanes', text: 'Local paper coverage', url: 'https://news.example/lanes' }))
      .toEqual({ question: 'Council votes on bike lanes', description: 'Local paper coverage\n\nhttps://news.example/lanes' });
  });
  it('pulls a link out of the text when the app sends no url', () => {
    expect(sharedPollDraft({ text: 'Is this the best ramen? https://ramen.example/top10' }))
      .toEqual({ question: 'Is this the best ramen?', description: 'https://ramen.example/top10' });
  });
  it('falls back to the link itself and clips long text', () => {
    expect(sharedPollDraft({ url: 'https://a.example/x' })?.question).toBe('https://a.example/x');
    expect(sharedPollDraft({ text: 'x'.repeat(400) })!.question.length).toBe(200);
  });
  it('ignores empty shares and handles repeated query params', () => {
    expect(sharedPollDraft({})).toBeNull();
    expect(sharedPollDraft({ title: ['  Hello  '] })?.question).toBe('Hello');
  });
});
