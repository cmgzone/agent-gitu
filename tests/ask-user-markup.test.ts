import { describe, expect, it } from 'vitest';
import { createProseStreamer, parseReplyAction, proseCutIndex } from '../src/agent/action-parser.js';

describe('ask_user markup tolerance', () => {
  it('turns the XML-ish block into a real ask_user action', () => {
    const action = parseReplyAction(
      'Where things stand: the core is built.\n\n' +
        '<ask_user>\n' +
        '<question>How should I finish the Merishaw ERP?</question>\n' +
        '<detail>The stopped run cannot be retried again.</detail>\n' +
        '<options>["Start a fresh coding task for the remaining modules", "Ship the current core as phase 1", "Stop here"]</options>\n' +
        '<recommended>Start a fresh coding task for the remaining modules</recommended>\n' +
        '</ask_user>',
    );
    expect(action).toMatchObject({
      type: 'ask_user',
      questions: [
        {
          question: 'How should I finish the Merishaw ERP?',
          detail: 'The stopped run cannot be retried again. Recommended: Start a fresh coding task for the remaining modules',
          options: ['Start a fresh coding task for the remaining modules', 'Ship the current core as phase 1', 'Stop here'],
        },
      ],
    });
  });

  it('reads bullet options and a canonical JSON body wrapped in the tag', () => {
    const bullets = parseReplyAction('<ask_user><question>Pick one</question><options>\n- Alpha\n- Beta\n</options></ask_user>');
    expect(bullets).toMatchObject({ type: 'ask_user', questions: [{ question: 'Pick one', options: ['Alpha', 'Beta'] }] });

    const json = parseReplyAction('<ask_user>{"question":"Which folder?","options":["C:/a","C:/b"]}</ask_user>');
    expect(json).toMatchObject({ type: 'ask_user', questions: [{ question: 'Which folder?', options: ['C:/a', 'C:/b'] }] });
  });

  it('leaves ordinary prose untouched', () => {
    expect(parseReplyAction('Just a normal answer with no action.')).toBeUndefined();
    expect(parseReplyAction('<ask_user>no question here</ask_user>')).toBeUndefined();
  });

  it('never streams the markup to the user, even split across chunks', () => {
    expect(proseCutIndex('Done. <ask_user>')).toBe(6);
    const chunks: string[] = [];
    const stream = createProseStreamer((chunk) => chunks.push(chunk));
    stream('Hello <ask_us');
    stream('er><question>Pick</question></ask_user>');
    expect(chunks.join('')).toBe('Hello ');
  });
});
