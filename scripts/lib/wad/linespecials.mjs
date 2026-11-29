// Doom line specials (vanilla 1-141). trigger: W1/WR walk, S1/SR switch, G1/GR gun,
// D1/DR door (use on the line itself, no tag), '-' static (set up at level start). category groups the
// effect; key = colour needed.
// Boom extended (142-272, BOOM_SPECIALS) and generalized (0x2F80+) specials are decoded by describeSpecial().

const T = (trigger, category, action, extra = {}) => ({ trigger, category, action, ...extra });

export const VANILLA_SPECIALS = {
  1: T('DR', 'door', 'Door open, wait, close', { monsters: true }),
  2: T('W1', 'door', 'Door open stay'),
  3: T('W1', 'door', 'Door close'),
  4: T('W1', 'door', 'Door open, wait, close', { monsters: true }),
  5: T('W1', 'floor', 'Floor raise to lowest adjacent ceiling'),
  6: T('W1', 'crusher', 'Crusher start (fast)'),
  7: T('S1', 'stairs', 'Stairs raise 8'),
  8: T('W1', 'stairs', 'Stairs raise 8'),
  9: T('S1', 'floor', 'Donut'),
  10: T('W1', 'lift', 'Lift lower, wait, raise', { monsters: true }),
  11: T('S1', 'exit', 'Exit level'),
  12: T('W1', 'light', 'Light to brightest adjacent'),
  13: T('W1', 'light', 'Light to 255'),
  14: T('S1', 'floor', 'Floor raise 32, change texture'),
  15: T('S1', 'floor', 'Floor raise 24, change texture'),
  16: T('W1', 'door', 'Door close, wait 30s, open'),
  17: T('W1', 'light', 'Light start blinking'),
  18: T('S1', 'floor', 'Floor raise to next higher'),
  19: T('W1', 'floor', 'Floor lower to highest adjacent'),
  20: T('S1', 'floor', 'Floor raise to next higher, change texture'),
  21: T('S1', 'lift', 'Lift lower, wait, raise'),
  22: T('W1', 'floor', 'Floor raise to next higher, change texture'),
  23: T('S1', 'floor', 'Floor lower to lowest adjacent'),
  24: T('G1', 'floor', 'Floor raise to lowest adjacent ceiling'),
  25: T('W1', 'crusher', 'Crusher start (slow)'),
  26: T('DR', 'door', 'Door open, wait, close', { key: 'blue' }),
  27: T('DR', 'door', 'Door open, wait, close', { key: 'yellow' }),
  28: T('DR', 'door', 'Door open, wait, close', { key: 'red' }),
  29: T('S1', 'door', 'Door open, wait, close'),
  30: T('W1', 'floor', 'Floor raise by shortest lower texture'),
  31: T('D1', 'door', 'Door open stay'),
  32: T('D1', 'door', 'Door open stay', { key: 'blue' }),
  33: T('D1', 'door', 'Door open stay', { key: 'red' }),
  34: T('D1', 'door', 'Door open stay', { key: 'yellow' }),
  35: T('W1', 'light', 'Light to 35'),
  36: T('W1', 'floor', 'Floor lower to 8 above highest adjacent (fast)'),
  37: T('W1', 'floor', 'Floor lower to lowest adjacent, change texture/type'),
  38: T('W1', 'floor', 'Floor lower to lowest adjacent'),
  39: T('W1', 'teleport', 'Teleport', { monsters: true }),
  40: T('W1', 'ceiling', 'Ceiling raise to highest adjacent'),
  41: T('S1', 'ceiling', 'Ceiling lower to floor'),
  42: T('SR', 'door', 'Door close'),
  43: T('SR', 'ceiling', 'Ceiling lower to floor'),
  44: T('W1', 'ceiling', 'Ceiling lower to 8 above floor'),
  45: T('SR', 'floor', 'Floor lower to highest adjacent'),
  46: T('GR', 'door', 'Door open stay'),
  47: T('G1', 'floor', 'Floor raise to next higher, change texture'),
  48: T('-', 'scroll', 'Scroll wall left'),
  49: T('S1', 'crusher', 'Ceiling crush and raise (slow)'),
  50: T('S1', 'door', 'Door close'),
  51: T('S1', 'exit', 'Secret exit'),
  52: T('W1', 'exit', 'Exit level'),
  53: T('W1', 'lift', 'Floor start perpetual move'),
  54: T('W1', 'lift', 'Floor stop perpetual move'),
  55: T('S1', 'floor', 'Floor raise to 8 below lowest ceiling, crush'),
  56: T('W1', 'floor', 'Floor raise to 8 below lowest ceiling, crush'),
  57: T('W1', 'crusher', 'Crusher stop'),
  58: T('W1', 'floor', 'Floor raise 24'),
  59: T('W1', 'floor', 'Floor raise 24, change texture/type'),
  60: T('SR', 'floor', 'Floor lower to lowest adjacent'),
  61: T('SR', 'door', 'Door open stay'),
  62: T('SR', 'lift', 'Lift lower, wait, raise'),
  63: T('SR', 'door', 'Door open, wait, close'),
  64: T('SR', 'floor', 'Floor raise to lowest adjacent ceiling'),
  65: T('SR', 'floor', 'Floor raise to 8 below lowest ceiling, crush'),
  66: T('SR', 'floor', 'Floor raise 24, change texture'),
  67: T('SR', 'floor', 'Floor raise 32, change texture'),
  68: T('SR', 'floor', 'Floor raise to next higher, change texture'),
  69: T('SR', 'floor', 'Floor raise to next higher'),
  70: T('SR', 'floor', 'Floor lower to 8 above highest adjacent (fast)'),
  71: T('S1', 'floor', 'Floor lower to 8 above highest adjacent (fast)'),
  72: T('WR', 'ceiling', 'Ceiling lower to 8 above floor'),
  73: T('WR', 'crusher', 'Crusher start (slow)'),
  74: T('WR', 'crusher', 'Crusher stop'),
  75: T('WR', 'door', 'Door close'),
  76: T('WR', 'door', 'Door close, wait 30s, open'),
  77: T('WR', 'crusher', 'Crusher start (fast)'),
  78: T('SR', 'texture', 'Change floor texture/type (numeric model)'),
  79: T('WR', 'light', 'Light to 35'),
  80: T('WR', 'light', 'Light to brightest adjacent'),
  81: T('WR', 'light', 'Light to 255'),
  82: T('WR', 'floor', 'Floor lower to lowest adjacent'),
  83: T('WR', 'floor', 'Floor lower to highest adjacent'),
  84: T('WR', 'floor', 'Floor lower to lowest adjacent, change texture/type'),
  85: T('-', 'scroll', 'Scroll wall right'),
  86: T('WR', 'door', 'Door open stay'),
  87: T('WR', 'lift', 'Floor start perpetual move'),
  88: T('WR', 'lift', 'Lift lower, wait, raise', { monsters: true }),
  89: T('WR', 'lift', 'Floor stop perpetual move'),
  90: T('WR', 'door', 'Door open, wait, close'),
  91: T('WR', 'floor', 'Floor raise to lowest adjacent ceiling'),
  92: T('WR', 'floor', 'Floor raise 24'),
  93: T('WR', 'floor', 'Floor raise 24, change texture/type'),
  94: T('WR', 'floor', 'Floor raise to 8 below lowest ceiling, crush'),
  95: T('WR', 'floor', 'Floor raise to next higher, change texture'),
  96: T('WR', 'floor', 'Floor raise by shortest lower texture'),
  97: T('WR', 'teleport', 'Teleport', { monsters: true }),
  98: T('WR', 'floor', 'Floor lower to 8 above highest adjacent (fast)'),
  99: T('SR', 'door', 'Door open stay (fast)', { key: 'blue' }),
  100: T('W1', 'stairs', 'Stairs raise 16 (fast)'),
  101: T('S1', 'floor', 'Floor raise to lowest adjacent ceiling'),
  102: T('S1', 'floor', 'Floor lower to highest adjacent'),
  103: T('S1', 'door', 'Door open stay'),
  104: T('W1', 'light', 'Light to darkest adjacent'),
  105: T('WR', 'door', 'Door open, wait, close (fast)'),
  106: T('WR', 'door', 'Door open stay (fast)'),
  107: T('WR', 'door', 'Door close (fast)'),
  108: T('W1', 'door', 'Door open, wait, close (fast)'),
  109: T('W1', 'door', 'Door open stay (fast)'),
  110: T('W1', 'door', 'Door close (fast)'),
  111: T('S1', 'door', 'Door open, wait, close (fast)'),
  112: T('S1', 'door', 'Door open stay (fast)'),
  113: T('S1', 'door', 'Door close (fast)'),
  114: T('SR', 'door', 'Door open, wait, close (fast)'),
  115: T('SR', 'door', 'Door open stay (fast)'),
  116: T('SR', 'door', 'Door close (fast)'),
  117: T('DR', 'door', 'Door open, wait, close (fast)'),
  118: T('D1', 'door', 'Door open stay (fast)'),
  119: T('W1', 'floor', 'Floor raise to next higher'),
  120: T('WR', 'lift', 'Lift lower, wait, raise (fast)'),
  121: T('W1', 'lift', 'Lift lower, wait, raise (fast)'),
  122: T('S1', 'lift', 'Lift lower, wait, raise (fast)'),
  123: T('SR', 'lift', 'Lift lower, wait, raise (fast)'),
  124: T('W1', 'exit', 'Secret exit'),
  125: T('W1', 'teleport', 'Teleport (monsters only)', { monstersOnly: true }),
  126: T('WR', 'teleport', 'Teleport (monsters only)', { monstersOnly: true }),
  127: T('S1', 'stairs', 'Stairs raise 16 (fast)'),
  128: T('WR', 'floor', 'Floor raise to next higher'),
  129: T('WR', 'floor', 'Floor raise to next higher (fast)'),
  130: T('W1', 'floor', 'Floor raise to next higher (fast)'),
  131: T('S1', 'floor', 'Floor raise to next higher (fast)'),
  132: T('SR', 'floor', 'Floor raise to next higher (fast)'),
  133: T('S1', 'door', 'Door open stay (fast)', { key: 'blue' }),
  134: T('SR', 'door', 'Door open stay (fast)', { key: 'red' }),
  135: T('S1', 'door', 'Door open stay (fast)', { key: 'red' }),
  136: T('SR', 'door', 'Door open stay (fast)', { key: 'yellow' }),
  137: T('S1', 'door', 'Door open stay (fast)', { key: 'yellow' }),
  138: T('SR', 'light', 'Light to 255'),
  139: T('SR', 'light', 'Light to 35'),
  140: T('S1', 'floor', 'Floor raise 512'),
  141: T('W1', 'crusher', 'Crusher start (silent)'),
};

// Boom extended specials (p_spec.c P_CrossCompatibleSpecialLine / P_ShootCompatibleSpecialLine and the
// P_SpawnCompatible* functions, p_switch.c P_UseSpecialLine, p_setup.c P_PostProcessCompatibleLineSpecial).
// 270 is not handled by the engine. A twin does the same engine call as a vanilla special, with another trigger.
const twin = (trigger, n) => ({ ...VANILLA_SPECIALS[n], trigger });
const TEX_TRIG = 'Change floor texture/type (trigger model)';
const TEX_NUM = VANILLA_SPECIALS[78].action;
const CEIL_FLOOR = 'Ceiling raise to highest adjacent, floor lower to lowest adjacent';
const CEIL_LOW = 'Ceiling lower to lowest adjacent ceiling';
const CEIL_FLR = 'Ceiling lower to highest adjacent floor';
const TELE_SILENT = 'Teleport (silent)';
const FLOOR_TOGGLE = 'Floor toggle between floor and ceiling (instant)';
const FLOOR_NEXT_LOWER = 'Floor lower to next lower adjacent';
const ELEV_UP = 'Elevator raise to next higher floor';
const ELEV_DOWN = 'Elevator lower to next lower floor';
const ELEV_LINE = "Elevator to the line's front-sector floor";
const LTELE = 'Teleport to line with same tag (silent)';
const LTELE_REV = 'Teleport to line with same tag (silent, reversed)';
const SCROLL_CEIL = 'Scroll ceiling of tagged sectors';
const SCROLL_FLOOR = 'Scroll floor of tagged sectors';
const SCROLL_CARRY = 'Scroll (carry objects) in tagged sectors';
const SCROLL_BOTH = 'Scroll floor and carry objects in tagged sectors';
const SCROLL_WALLS = 'Scroll walls with the same tag as this line';

export const BOOM_SPECIALS = {
  142: twin('W1', 140), 143: twin('W1', 66), 144: twin('W1', 67), 145: twin('W1', 41), 146: twin('W1', 9),
  147: twin('WR', 140), 148: twin('WR', 66), 149: twin('WR', 67), 150: twin('WR', 141),
  151: T('WR', 'ceiling', CEIL_FLOOR), 152: twin('WR', 41),
  153: T('W1', 'texture', TEX_TRIG), 154: T('WR', 'texture', TEX_TRIG),
  155: twin('WR', 9), 156: twin('WR', 17), 157: twin('WR', 104),
  158: twin('S1', 30), 159: twin('S1', 37), 160: twin('S1', 59), 161: twin('S1', 58), 162: twin('S1', 53),
  163: twin('S1', 54), 164: twin('S1', 6), 165: twin('S1', 141), 166: T('S1', 'ceiling', CEIL_FLOOR),
  167: twin('S1', 44), 168: twin('S1', 57), 169: twin('S1', 12), 170: twin('S1', 35), 171: twin('S1', 13),
  172: twin('S1', 17), 173: twin('S1', 104), 174: twin('S1', 39), 175: twin('S1', 16),
  176: twin('SR', 30), 177: twin('SR', 37), 178: twin('SR', 140), 179: twin('SR', 59), 180: twin('SR', 58),
  181: twin('SR', 53), 182: twin('SR', 54), 183: twin('SR', 6), 184: twin('SR', 25), 185: twin('SR', 141),
  186: T('SR', 'ceiling', CEIL_FLOOR), 187: twin('SR', 44), 188: twin('SR', 57),
  189: T('S1', 'texture', TEX_TRIG), 190: T('SR', 'texture', TEX_TRIG),
  191: twin('SR', 9), 192: twin('SR', 12), 193: twin('SR', 17), 194: twin('SR', 104), 195: twin('SR', 39),
  196: twin('SR', 16),
  197: T('G1', 'exit', 'Exit level'), 198: T('G1', 'exit', 'Secret exit'),
  199: T('W1', 'ceiling', CEIL_LOW), 200: T('W1', 'ceiling', CEIL_FLR),
  201: T('WR', 'ceiling', CEIL_LOW), 202: T('WR', 'ceiling', CEIL_FLR),
  203: T('S1', 'ceiling', CEIL_LOW), 204: T('S1', 'ceiling', CEIL_FLR),
  205: T('SR', 'ceiling', CEIL_LOW), 206: T('SR', 'ceiling', CEIL_FLR),
  207: T('W1', 'teleport', TELE_SILENT, { monsters: true }),
  208: T('WR', 'teleport', TELE_SILENT, { monsters: true }),
  209: T('S1', 'teleport', TELE_SILENT, { monsters: true }),
  210: T('SR', 'teleport', TELE_SILENT, { monsters: true }),
  211: T('SR', 'floor', FLOOR_TOGGLE), 212: T('WR', 'floor', FLOOR_TOGGLE),
  213: T('-', 'light', 'Floor light from this sector to tagged sectors'),
  214: T('-', 'scroll', `${SCROLL_CEIL} (accelerative)`), 215: T('-', 'scroll', `${SCROLL_FLOOR} (accelerative)`),
  216: T('-', 'scroll', `${SCROLL_CARRY} (accelerative)`), 217: T('-', 'scroll', `${SCROLL_BOTH} (accelerative)`),
  218: T('-', 'scroll', `${SCROLL_WALLS} (accelerative)`),
  219: T('W1', 'floor', FLOOR_NEXT_LOWER), 220: T('WR', 'floor', FLOOR_NEXT_LOWER),
  221: T('S1', 'floor', FLOOR_NEXT_LOWER), 222: T('SR', 'floor', FLOOR_NEXT_LOWER),
  223: T('-', 'friction', 'Friction in tagged sectors'),
  224: T('-', 'pusher', 'Wind in tagged sectors'), 225: T('-', 'pusher', 'Current in tagged sectors'),
  226: T('-', 'pusher', 'Point push/pull in tagged sectors'),
  227: T('W1', 'lift', ELEV_UP), 228: T('WR', 'lift', ELEV_UP), 229: T('S1', 'lift', ELEV_UP), 230: T('SR', 'lift', ELEV_UP),
  231: T('W1', 'lift', ELEV_DOWN), 232: T('WR', 'lift', ELEV_DOWN), 233: T('S1', 'lift', ELEV_DOWN), 234: T('SR', 'lift', ELEV_DOWN),
  235: T('W1', 'lift', ELEV_LINE), 236: T('WR', 'lift', ELEV_LINE), 237: T('S1', 'lift', ELEV_LINE), 238: T('SR', 'lift', ELEV_LINE),
  239: T('W1', 'texture', TEX_NUM), 240: T('WR', 'texture', TEX_NUM), 241: T('S1', 'texture', TEX_NUM),
  242: T('-', 'transfer', 'Heights (deep water) / colormaps from this sector to tagged sectors'),
  243: T('W1', 'teleport', LTELE, { monsters: true }), 244: T('WR', 'teleport', LTELE, { monsters: true }),
  245: T('-', 'scroll', `${SCROLL_CEIL} (displacement)`), 246: T('-', 'scroll', `${SCROLL_FLOOR} (displacement)`),
  247: T('-', 'scroll', `${SCROLL_CARRY} (displacement)`), 248: T('-', 'scroll', `${SCROLL_BOTH} (displacement)`),
  249: T('-', 'scroll', `${SCROLL_WALLS} (displacement)`),
  250: T('-', 'scroll', SCROLL_CEIL), 251: T('-', 'scroll', SCROLL_FLOOR), 252: T('-', 'scroll', SCROLL_CARRY),
  253: T('-', 'scroll', SCROLL_BOTH), 254: T('-', 'scroll', SCROLL_WALLS),
  255: T('-', 'scroll', 'Scroll wall by sidedef offsets'),
  256: twin('WR', 8), 257: twin('WR', 100), 258: twin('SR', 8), 259: twin('SR', 100),
  260: T('-', 'translucent', 'Translucent middle texture'),
  261: T('-', 'light', 'Ceiling light from this sector to tagged sectors'),
  262: T('W1', 'teleport', LTELE_REV, { monsters: true }), 263: T('WR', 'teleport', LTELE_REV, { monsters: true }),
  264: T('W1', 'teleport', `${LTELE_REV} (monsters only)`, { monstersOnly: true }),
  265: T('WR', 'teleport', `${LTELE_REV} (monsters only)`, { monstersOnly: true }),
  266: T('W1', 'teleport', `${LTELE} (monsters only)`, { monstersOnly: true }),
  267: T('WR', 'teleport', `${LTELE} (monsters only)`, { monstersOnly: true }),
  268: T('W1', 'teleport', 'Teleport (silent, monsters only)', { monstersOnly: true }),
  269: T('WR', 'teleport', 'Teleport (silent, monsters only)', { monstersOnly: true }),
  271: T('-', 'transfer', "Sky from this line's upper texture to tagged sectors"),
  272: T('-', 'transfer', "Sky from this line's upper texture to tagged sectors (flipped)"),
};

// Static specials acting on the sectors carrying the line's tag, and line-to-line teleports (tag names lines).
const STATIC_SECTOR_TAG = new Set([213, 214, 215, 216, 217, 223, 224, 225, 226, 242, 245, 246, 247, 248,
  250, 251, 252, 253, 261, 271, 272]);
const LINE_TAG = new Set([243, 244, 262, 263, 264, 265, 266, 267]);

// True when the special acts on the sectors carrying the line's tag (feeds "affects").
// D-type specials act on the sector behind the line, not on tagged sectors.
export function usesTag(def) {
  if (!def) return false;
  if (STATIC_SECTOR_TAG.has(def.special)) return true;
  if (LINE_TAG.has(def.special)) return false;
  return !def.trigger.startsWith('D') && def.trigger !== '-' &&
    !['exit'].includes(def.category);
}

// keykind_e: AnyKey, RCard, BCard, YCard, RSkull, BSkull, YSkull, AllKeys
const LOCK_KEYS = ['any', 'red', 'blue', 'yellow', 'red', 'blue', 'yellow', 'all'];

export function describeSpecial(special) {
  if (!special) return null;
  if (VANILLA_SPECIALS[special]) return { special, ...VANILLA_SPECIALS[special] };
  if (BOOM_SPECIALS[special]) return { special, ...BOOM_SPECIALS[special] };
  // Boom generalized range is [GenCrusherBase 0x2f80, GenEnd 0x8000); the engine ignores higher values
  if (special >= 0x2f80 && special < 0x8000) {
    // Boom generalized: low 3 bits of the type-specific range encode the trigger
    const triggers = ['W1', 'WR', 'S1', 'SR', 'G1', 'GR', 'D1', 'DR'];
    const ranges = [
      [0x6000, 'floor'], [0x4000, 'ceiling'], [0x3c00, 'door'], [0x3800, 'door'],
      [0x3400, 'lift'], [0x3000, 'stairs'], [0x2f80, 'crusher'],
    ];
    const [, category] = ranges.find(([base]) => special >= base);
    // locked doors: key kind in bits 6-8 (LockedKey 0x01c0, keykind_e in p_spec.h); colour only, since
    // bit 9 (LockedNKeys) just makes card and skull interchangeable
    const key = special >= 0x3800 && special < 0x3c00 ? LOCK_KEYS[(special & 0x1c0) >> 6] : undefined;
    return { special, trigger: triggers[special & 7], category, action: `Generalized ${category}`, key };
  }
  return { special, trigger: '?', category: 'unknown', action: `Special ${special} (not in table)` };
}
