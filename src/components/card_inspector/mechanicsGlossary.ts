/**
 * Bundled concise keyword/ability reminders for the Card Inspector mechanic
 * chips. These are short player-facing reminders, not full Comprehensive
 * Rules replacement text, and work fully offline.
 */
export interface MechanicChipData {
  name: string;
  reminder: string;
}

interface MechanicEntry {
  name: string;
  reminder: string;
  /** Extra spellings/phrases to detect (defaults to the entry name). */
  match?: string[];
}

const MECHANICS: MechanicEntry[] = [
  // Evergreen & core keyword abilities
  { name: 'Deathtouch', reminder: 'Any amount of damage this deals to a creature is enough to destroy it.' },
  { name: 'Defender', reminder: 'This creature can’t attack.' },
  { name: 'Double strike', reminder: 'This creature deals both first-strike and regular combat damage.' },
  { name: 'First strike', reminder: 'This creature deals combat damage before creatures without first strike.' },
  { name: 'Flash', reminder: 'You may cast this spell any time you could cast an instant.' },
  { name: 'Flying', reminder: 'This creature can’t be blocked except by creatures with flying or reach.' },
  { name: 'Haste', reminder: 'This creature can attack and use tap abilities the turn it comes under your control.' },
  { name: 'Hexproof', reminder: 'This permanent can’t be the target of spells or abilities your opponents control.' },
  { name: 'Indestructible', reminder: 'Damage and effects that say “destroy” don’t destroy this permanent.' },
  { name: 'Lifelink', reminder: 'Damage dealt by this source also causes you to gain that much life.' },
  { name: 'Menace', reminder: 'This creature can’t be blocked except by two or more creatures.' },
  { name: 'Reach', reminder: 'This creature can block creatures with flying.' },
  { name: 'Trample', reminder: 'Excess combat damage beyond lethal can be assigned to the defending player or planeswalker.' },
  { name: 'Vigilance', reminder: 'Attacking doesn’t cause this creature to tap.' },
  { name: 'Ward', reminder: 'Whenever this permanent becomes the target of a spell or ability an opponent controls, counter it unless they pay the ward cost.' },
  { name: 'Prowess', reminder: 'This creature gets +1/+1 until end of turn whenever you cast a noncreature spell.' },
  { name: 'Shroud', reminder: 'This permanent can’t be the target of spells or abilities.' },
  { name: 'Protection', reminder: 'Protection from a quality prevents damage, blocking, targeting, and attachment by sources with that quality.' },
  { name: 'Partner', reminder: 'You may have two commanders if both have partner.' },
  { name: 'Companion', reminder: 'A companion starts outside the game and can be put into your hand for {3} if your deck meets its condition.' },
  { name: 'Mutate', reminder: 'You may cast this for its mutate cost and merge it onto a non-Human creature you own.' },
  { name: 'Bestow', reminder: 'If you cast this for its bestow cost, it becomes an Aura enchantment attached to a creature.' },
  { name: 'Embalm', reminder: 'Exile this card from your graveyard and pay its embalm cost to create a white Zombie token copy.' },
  { name: 'Eternalize', reminder: 'Exile this card from your graveyard and pay its eternalize cost to create a black 4/4 Zombie token copy.' },
  { name: 'Afterlife', reminder: 'When this permanent dies, create that many 1/1 white and black Spirit creature tokens with flying.' },

  // Spell & activated abilities
  { name: 'Equip', reminder: 'Pay the equip cost as a sorcery to attach this Equipment to a creature you control.' },
  { name: 'Enchant', reminder: 'This Aura enters attached to a legal permanent or player.' },
  { name: 'Cycling', reminder: 'Discard this card and pay its cycling cost to draw a card.' },
  { name: 'Flashback', reminder: 'You may cast this card from your graveyard for its flashback cost, then exile it.' },
  { name: 'Jump-start', reminder: 'You may cast this card from your graveyard by discarding a card in addition to its other costs, then exile it.' },
  { name: 'Escape', reminder: 'You may cast this card from your graveyard for its escape cost, then exile it.' },
  { name: 'Disturb', reminder: 'You may cast this card transformed from your graveyard for its disturb cost.' },
  { name: 'Kicker', reminder: 'You may pay the kicker cost as an additional cost to get the listed bonus.' },
  { name: 'Multikicker', reminder: 'You may pay the multikicker cost any number of times as an additional cost.' },
  { name: 'Convoke', reminder: 'Your creatures can help pay this spell’s mana cost by tapping.' },
  { name: 'Improvise', reminder: 'Your artifacts can help pay this spell’s generic mana cost by tapping.' },
  { name: 'Delve', reminder: 'Exile cards from your graveyard to pay for each {1} of this spell’s cost.' },
  { name: 'Affinity', reminder: 'This spell costs less to cast for each permanent you control of the listed kind.' },
  { name: 'Cascade', reminder: 'When you cast this spell, exile cards until you exile a nonland card with lesser mana value and cast it for free.' },
  { name: 'Storm', reminder: 'Copy this spell for each spell cast before it this turn.' },
  { name: 'Buyback', reminder: 'You may pay the buyback cost as an additional cost to return this spell to your hand instead of graveyard.' },
  { name: 'Echo', reminder: 'At the beginning of your next upkeep, pay its echo cost or sacrifice it.' },
  { name: 'Madness', reminder: 'If you discard this card, you may cast it for its madness cost instead of putting it into your graveyard.' },
  { name: 'Evoke', reminder: 'You may cast this for its evoke cost; if you do, sacrifice it when it enters.' },
  { name: 'Dash', reminder: 'You may cast this for its dash cost; if you do, it gains haste and returns to your hand at end of turn.' },
  { name: 'Prowl', reminder: 'You may cast this for its prowl cost if you dealt combat damage to a player this turn with a creature of the listed type.' },
  { name: 'Foretell', reminder: 'During your turn you may pay {2} to exile this face down; you may cast it for its foretell cost on a later turn.' },
  { name: 'Suspend', reminder: 'Rather than cast this card, you may exile it with time counters and cast it for free when the last is removed.' },
  { name: 'Vanishing', reminder: 'This permanent enters with time counters and you remove one at upkeep; when the last is removed, sacrifice it.' },
  { name: 'Fading', reminder: 'This permanent enters with fade counters and you remove one at upkeep; when the last is removed, sacrifice it.' },
  { name: 'Dredge', reminder: 'Rather than draw a card, you may mill that many cards and return this card from your graveyard to your hand.' },
  { name: 'Cipher', reminder: 'You may exile this spell encoded on a creature you control; that creature gains its cast trigger.' },
  { name: 'Retrace', reminder: 'You may cast this from your graveyard by discarding a land card in addition to its other costs.' },
  { name: 'Overload', reminder: 'You may cast this spell for its overload cost to replace each “target” with “each”.' },
  { name: 'Strive', reminder: 'You may pay the strive cost once for each additional target beyond the first.' },
  { name: 'Replicate', reminder: 'You may pay the replicate cost any number of times as an additional cost to copy this spell.' },
  { name: 'Bloodthirst', reminder: 'If an opponent was dealt damage this turn, this creature enters with N +1/+1 counters.' },
  { name: 'Graft', reminder: 'This permanent enters with +1/+1 counters and can move them onto creatures that enter.' },
  { name: 'Modular', reminder: 'This artifact creature enters with +1/+1 counters and moves them to another artifact creature when it dies.' },
  { name: 'Sunburst', reminder: 'This permanent enters with a charge counter or +1/+1 counter for each color of mana spent to cast it.' },
  { name: 'Riot', reminder: 'This creature enters with your choice of a +1/+1 counter or haste.' },
  { name: 'Adapt', reminder: 'If this creature has no +1/+1 counters, pay its adapt cost to put that many +1/+1 counters on it.' },
  { name: 'Amplify', reminder: 'As this creature enters, reveal creature cards of the listed type from your hand and put that many +1/+1 counters on it per card.' },
  { name: 'Annihilator', reminder: 'Whenever this attacks, defending player sacrifices N permanents.' },
  { name: 'Battle cry', reminder: 'Whenever this attacks, each other attacking creature gets +1/+0 until end of turn.' },
  { name: 'Bushido', reminder: 'Whenever this blocks or becomes blocked, it gets +N/+N until end of turn.' },
  { name: 'Exalted', reminder: 'Whenever a creature you control attacks alone, it gets +1/+1 until end of turn.' },
  { name: 'Extort', reminder: 'Whenever you cast a spell, you may pay {W/B}; if you do, each opponent loses 1 life and you gain that much life.' },
  { name: 'Fabricate', reminder: 'This creature enters with your choice of N +1/+1 counters or N 1/1 colorless Servo artifact creature tokens.' },
  { name: 'Renown', reminder: 'If this creature isn’t renowned, it becomes renowned and gets N +1/+1 counters when it deals combat damage to a player.' },
  { name: 'Rampage', reminder: 'Whenever this becomes blocked, it gets +N/+N for each creature blocking it beyond the first.' },
  { name: 'Flanking', reminder: 'Creatures without flanking blocking this get -1/-1 until end of turn.' },
  { name: 'Provoke', reminder: 'When this attacks, you may untap target creature and it blocks this if able.' },
  { name: 'Absorb', reminder: 'If a source would deal damage to this creature, prevent N of that damage.' },
  { name: 'Tribute', reminder: 'As this creature enters, an opponent may put N +1/+1 counters on it; if they don’t, it gets the listed bonus.' },
  { name: 'Unleash', reminder: 'You may have this enter with a +1/+1 counter; if you do, it can’t block.' },
  { name: 'Wither', reminder: 'Damage this source deals to creatures is dealt in the form of -1/-1 counters.' },
  { name: 'Infect', reminder: 'This source deals damage to creatures in -1/-1 counters and to players in poison counters.' },
  { name: 'Toxic', reminder: 'Players dealt combat damage by this creature also get N poison counters.' },
  { name: 'Persist', reminder: 'When this creature dies, if it had no -1/-1 counters, return it to the battlefield with a -1/-1 counter.' },
  { name: 'Undying', reminder: 'When this creature dies, if it had no +1/+1 counters, return it to the battlefield with a +1/+1 counter.' },
  { name: 'Scavenge', reminder: 'Exile this creature card from your graveyard to put +1/+1 counters equal to its power on target creature.' },
  { name: 'Bloodrush', reminder: 'Discard this creature card and pay its bloodrush cost to give target attacking creature its power/toughness boost.' },
  { name: 'Crew', reminder: 'Tap creatures you control with total power N or more to turn this Vehicle into an artifact creature until end of turn.' },
  { name: 'Saddle', reminder: 'Tap creatures you control with total power N or more to saddle this Mount; saddled Mounts get the listed bonus.' },
  { name: 'Mobilize', reminder: 'Whenever this attacks, create N tapped attacking 1/1 red Warrior tokens; sacrifice them at end of combat.' },
  { name: 'Offspring', reminder: 'You may pay the offspring cost as an additional cost; if you do, create a 1/1 token copy of this creature when it enters.' },
  { name: 'Backup', reminder: 'When this enters, put N +1/+1 counters on target creature; if it’s another creature, it also gains this creature’s abilities.' },
  { name: 'Training', reminder: 'Whenever this attacks with a creature with greater power, put a +1/+1 counter on this creature.' },
  { name: 'Blitz', reminder: 'You may cast this for its blitz cost; it gains haste and “When this dies, draw a card”, and is sacrificed at end of turn.' },
  { name: 'Casualty', reminder: 'You may sacrifice a creature with power N or more as an additional cost to copy this spell.' },
  { name: 'Connive', reminder: 'Draw a card, discard a card, then put a +1/+1 counter on the conniving creature if you discarded a nonland card.' },
  { name: 'Shield counter', reminder: 'If a permanent with a shield counter would be destroyed or dealt damage, remove a shield counter instead.' },
  { name: 'Reconfigure', reminder: 'Pay the reconfigure cost as a sorcery to attach or unattach this Equipment; while attached, it becomes a creature.' },
  { name: 'Daybound', reminder: 'This permanent enters daybound; it transforms to its nightbound face when a player casts no spells during their turn.' },
  { name: 'Nightbound', reminder: 'This permanent transforms back to its daybound face when a player casts two or more spells during their turn.' },
  { name: 'Cleave', reminder: 'You may cast this spell for its cleave cost; if you do, ignore the bracketed text.' },
  { name: 'Exploit', reminder: 'When this creature enters, you may sacrifice a creature; if you do, draw a card or get the listed effect.' },
  { name: 'Improvise', reminder: 'Your artifacts can help pay this spell’s generic mana cost by tapping.' },
  { name: 'Energy', reminder: 'Energy is a resource counter; pay energy costs to spend it. It doesn’t leave your pool between steps.' },
  { name: 'Craft', reminder: 'Pay the craft cost plus exiling listed materials at sorcery speed to exile this and return it transformed.' },
  { name: 'Bargain', reminder: 'You may sacrifice an artifact, enchantment, or token as an additional cost to get the listed bonus.' },
  { name: 'Role token', reminder: 'A Role is an Aura enchantment token attached to a creature; a creature can have only one Role at a time.' },
  { name: 'Disguise', reminder: 'Cast this face down as a 2/2 creature with ward {2}; turn it face up by paying its disguise cost.' },
  { name: 'Cloak', reminder: 'A cloaked card enters face down as a 2/2 creature with ward {2}; turn it face up by paying its mana cost if it’s a creature card.' },
  { name: 'Suspect', reminder: 'A suspected creature has menace and can’t block.' },
  { name: 'Manifest', reminder: 'Turn a card face down as a 2/2 creature; turn it face up if it’s a creature card by paying its mana cost.' },
  { name: 'Manifest dread', reminder: 'Look at the top two cards, manifest one and put the other into your graveyard.' },
  { name: 'Collect evidence', reminder: 'Exile cards with total mana value N or greater from your graveyard as an additional cost.' },
  { name: 'Start your engines!', reminder: 'If you control no speed, your speed becomes 1. Once per turn on your turn, if an opponent lost life, your speed increases by 1 up to 4.', match: ['start your engines', 'start your engines!'] },
  { name: 'Max speed', reminder: 'Your speed maxes at 4; abilities that check max speed are active once your speed is 4.' },
  { name: 'Plot', reminder: 'Pay the plot cost during your main phase to exile this face up; you may cast it without paying its mana cost on a later turn.' },
  { name: 'Warp', reminder: 'You may cast this for its warp cost; if you do, exile it at the beginning of the next end step.' },
  { name: 'Impending', reminder: 'You may cast this for its impending cost; it enters with N time counters and isn’t a creature while it has them.' },
  { name: 'Spree', reminder: 'Choose one or more additional costs; this spell gains the corresponding mode for each cost paid.' },
  { name: 'Harmonize', reminder: 'You may tap a creature you control with mana value 4 or greater rather than pay this spell’s harmonize cost.' },
  { name: 'Endure', reminder: 'When this permanent enters, choose to put N +1/+1 counters on it or create an N/N white Spirit creature token.' },
  { name: 'Gift', reminder: 'You may promise a gift to an opponent as an additional cost; if you do, they get the gift when this enters.' },
  { name: 'Surveil', reminder: 'Look at the top N cards of your library, then put any number into your graveyard and the rest on top in any order.' },
  { name: 'Scry', reminder: 'Look at the top N cards of your library, then put any number on the bottom and the rest on top in any order.' },
  { name: 'Mill', reminder: 'Put the top N cards of a player’s library into their graveyard.' },
  { name: 'Proliferate', reminder: 'Choose any number of permanents and/or players with counters on them, then give each another counter of each kind already there.' },
  { name: 'Amass', reminder: 'Create a 0/0 Army token if you don’t control one, then put N +1/+1 counters on it.' },
  { name: 'Explore', reminder: 'Reveal the top card of your library; if it’s a land put it into your hand, otherwise put a +1/+1 counter on this creature.' },
  { name: 'Adapt', reminder: 'If this creature has no +1/+1 counters, pay its adapt cost to put that many +1/+1 counters on it.' },
  { name: 'Prepared', reminder: 'This creature enters prepared. Once its prepare spell or ability is used, it becomes unprepared and can’t be used again until prepared again.', match: ['prepared', 'prepare'] },
  { name: 'Conjure', reminder: 'Conjuring creates a card in the listed zone from outside the game; conjured cards aren’t cards in your deck.' },
  { name: 'Seek', reminder: 'Seek puts a random card matching the description from your library into your hand.' },
  { name: 'Draft', reminder: 'This card has special draft-matters text used while drafting; it is not a normal gameplay keyword.' },
  { name: 'Increment', reminder: 'Increment is a keyword action used by this card’s rules; follow its specific reminder text.' },
];

const ENTRY_BY_KEY = new Map<string, MechanicEntry>();
const PATTERN_ENTRIES: Array<{ entry: MechanicEntry; regex: RegExp }> = [];
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

for (const entry of MECHANICS) {
  const keys = new Set<string>([entry.name.toLowerCase(), ...(entry.match || []).map((m) => m.toLowerCase())]);
  for (const key of keys) {
    if (!ENTRY_BY_KEY.has(key)) ENTRY_BY_KEY.set(key, entry);
  }
  const patterns = entry.match && entry.match.length > 0 ? entry.match : [entry.name];
  const regex = new RegExp(`\\b(?:${patterns.map(escapeRegExp).join('|')})\\b`, 'i');
  PATTERN_ENTRIES.push({ entry, regex });
}

export const getCardMechanics = (
  keywords?: string[] | null,
  oracleText?: string | null
): MechanicChipData[] => {
  const out: MechanicChipData[] = [];
  const seen = new Set<string>();
  const add = (entry: MechanicEntry) => {
    const key = entry.name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name: entry.name, reminder: entry.reminder });
  };
  const addRaw = (raw: string) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    const entry =
      ENTRY_BY_KEY.get(lower) ||
      ENTRY_BY_KEY.get(lower.replace(/\s*[\{\(].*$/, '').trim());
    if (entry) {
      add(entry);
    } else if (!seen.has(lower)) {
      seen.add(lower);
      out.push({
        name: trimmed,
        reminder: `No bundled rules reminder for “${trimmed}” yet — check the card’s printed rules text.`,
      });
    }
  };

  for (const kw of keywords || []) addRaw(kw);

  const text = String(oracleText || '');
  if (text) {
    const detected: Array<{ entry: MechanicEntry; index: number }> = [];
    for (const { entry, regex } of PATTERN_ENTRIES) {
      const match = regex.exec(text);
      if (match && match.index >= 0) {
        detected.push({ entry, index: match.index });
      }
    }
    detected.sort((a, b) => a.index - b.index);
    for (const { entry } of detected) add(entry);
  }

  return out;
};

/** Terms for the given mechanic chips, including alternate spellings/phrases
 * used by the glossary (e.g. "start your engines"). Sorted longest-first so
 * multi-word mechanics take precedence when highlighting rules text. */
export const getMechanicHighlightTerms = (mechanics: MechanicChipData[]): string[] => {
  const seen = new Set<string>();
  const terms: string[] = [];
  const add = (raw?: string) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    terms.push(trimmed);
  };
  for (const mechanic of mechanics || []) {
    const entry = ENTRY_BY_KEY.get(mechanic.name.toLowerCase());
    if (entry) {
      add(entry.name);
      for (const alt of entry.match || []) add(alt);
    } else {
      add(mechanic.name);
    }
  }
  return terms.sort((a, b) => b.length - a.length);
};
