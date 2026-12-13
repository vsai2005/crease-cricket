import { describe, expect, it } from 'vitest';
import { thisOver } from '../apps/web/src/stadiumDressing';

const ball = (runs: number, more: Partial<{ wicket: boolean; extra: string | null; legal: boolean }> = {}) => ({ runs, wicket: false, ...more });

describe('big screen: this over', () => {
  it('marks runs, wickets and extras for the current over only', () => {
    expect(thisOver([ball(0), ball(4), ball(0, { wicket: true }), ball(1, { extra: 'wide', legal: false }), ball(6)])).toEqual(['0', '4', 'W', 'wd', '6']);
    const sixLegal = [ball(1), ball(1), ball(1), ball(1), ball(1), ball(1)];
    expect(thisOver(sixLegal)).toHaveLength(6);
    // The seventh delivery (even an extra) starts the next over.
    expect(thisOver([...sixLegal, ball(1, { extra: 'no-ball', legal: false })])).toEqual(['nb']);
    expect(thisOver([...sixLegal, ball(3, { extra: 'wide', legal: false }), ball(2)])).toEqual(['wd2', '2']);
  });
});
