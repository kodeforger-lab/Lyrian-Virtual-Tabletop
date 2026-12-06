// guide.js: the builder's helper character. Original name and original wording; the portrait is a media slot until art is supplied.
import * as R from '../rules/build.js';

export const GUIDE = { name: 'Quill', role: 'Registrar' };

const plural = (n, a, b) => (n === 1 ? a : b || a + 's');

/** One line for the dialogue box, chosen from where the player is. `S` is the wizard state. */
export function guideLine(S) {
  const { D, b } = S; const bu = R.budgets(b, D); const step = R.STEPS[S.step].id;
  if (S.hint) return S.hint;
  if (step === 'race') {
    if (S.rs === 'game') return b.game ? 'Good. You can change the game any time before you finish.' : 'Welcome to the registry. First, which game is this character for?';
    if (S.rs === 'race') {
      const r = R.raceDef(b, D);
      if (!r) return 'Each race gives a small stat bonus and its own ancestries. Pick the one you picture.';
      if (r.choice) return 'Human: you choose the +1 yourself, one main stat and one sub stat, and keep a 100 EXP head start.';
      if (r.special) return 'Hybrids cost 200 breakthrough EXP up front. Think it over before you commit.';
      if (r.houses) return 'Demon: your house sets a middle name and a signature ability.';
      return `${r.name}: +1 ${r.main}, +1 ${r.sub}. ${r.ancestries.length} ancestries follow.`;
    }
    if (S.rs === 'human') return 'Pick one main stat and one sub stat. Each gets +1.';
    if (S.rs === 'hybrid') return 'Choose the hybrid type, then the base race whose bonus you will use.';
    if (S.rs === 'house') return 'Your house name becomes your middle name. Mixed House takes two houses.';
    return 'Now your ancestry. Each one carries its own traits.';
  }
  if (step === 'stats') {
    if (S.hint === '' && S.hoverStat) return D.statNotes[S.hoverStat];
    if (S.ss === 'main') return S.selTok ? `Token ${S.selTok} is in hand. Tap the stat that should get it.` : 'Tap a token, then a main stat. The race bonus is added on top.';
    if (S.ss === 'sub') return S.selTok ? `Token ${S.selTok} is in hand. Tap the sub stat that should get it.` : 'Same again for the five sub stats.';
    return 'This is how the numbers come out. Check the derived stats before you confirm.';
  }
  if (step === 'bt') {
    if (bu.btLeft === 0) return 'Breakthrough EXP is all spent. On to classes whenever you are ready.';
    return `You have ${bu.btLeft} of ${bu.btTotal} EXP for breakthroughs. Whatever is left when you move on is lost.`;
  }
  if (step === 'classes') {
    if (!b.classes.length) return `Unlocking a class costs EXP and 1 interlude point. You have ${bu.classLeft} EXP and ${bu.ipLeft} ${plural(bu.ipLeft, 'point')}.`;
    if (bu.ipLeft > 0) return `${bu.ipLeft} interlude ${plural(bu.ipLeft, 'point')} left. Unspent points can go to a Job, Train or Other action.`;
    return 'Level a class up to 8 to master it and open the next tier.';
  }
  if (step === 'skills') {
    const s = bu.sources[S.srcIdx] || bu.sources[0];
    return s.left > 0 ? `${s.label}: ${s.left} ${plural(s.left, 'point')} left to place.` : `${s.label} is fully placed. Use Next Source for the rest.`;
  }
  if (step === 'equip') return bu.climLeft >= 0 ? `${bu.climLeft} Clim to spend. Items marked Varies need a price from your GM.` : 'The cart is over budget. Remove something or turn on Override.';
  const errs = R.validate(b, D, { final: true });
  return errs.length ? `${errs.length} ${plural(errs.length, 'thing')} to fix before this can be completed.` : 'Everything checks out. Name the character, then complete it.';
}
