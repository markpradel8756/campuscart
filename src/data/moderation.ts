export type ProhibitedCategory =
  | 'Drugs & Controlled Substances'
  | 'Alcohol & Liquor'
  | 'Tobacco & Vapes'
  | 'Weapons & Explosives'
  | 'Dangerous & Hazardous Items'

export interface ModerationResult {
  blocked: boolean
  categories: ProhibitedCategory[]
  matchedKeywords: string[]
  reason: string
}

interface ModerationRule {
  category: ProhibitedCategory
  terms: string[]
}

const SAFE_PHRASE_EXCLUSIONS: RegExp[] = [
  /\b(rubbing|ethyl|isopropyl|sanitizer|disinfectant|70%|70 percent|medical)\s+alcohol\b/gi,
  /\balcohol\s+(spray|swab|swabs|pad|pads|wipe|wipes|dispenser|bottle|gel|sanitizer)\b/gi,
  /\b(glue|hot\s*glue|heat|water|nerf|toy|massage|price|label|tag|staple|caulk|spray|paint)\s+guns?\b/gi,
  /\b(butter|plastic|palette|putty|craft|utility)\s+knives?\b/gi,
  /\b(butter|plastic|palette|putty)\s+knife\b/gi,
  /\b(root|ginger)\s+beer\b/gi,
  /\b(wine\s+(red|color|colored|colour|coloured|shade))\b/gi,
  /\b(alcohol[-\s]?free)\b/gi,
  /\b(smoke[-\s]?free|no\s+smoking)\b/gi,
]

const MODERATION_RULES: ModerationRule[] = [
  {
    category: 'Drugs & Controlled Substances',
    terms: [
      'marijuana',
      'cannabis',
      'weed',
      'kush',
      'hashish',
      'cocaine',
      'crack cocaine',
      'shabu',
      'meth',
      'methamphetamine',
      'crystal meth',
      'ecstasy',
      'mdma',
      'heroin',
      'fentanyl',
      'lsd',
      'opium',
      'opioid',
      'opioids',
      'ketamine',
      'xanax',
      'valium',
      'oxycodone',
      'percocet',
      'adderall',
      'illegal drugs',
      'illegal drug',
      'narcotics',
      'narcotic',
      'thc',
      'cbd oil',
      'bong',
      'drug paraphernalia',
      'magic mushrooms',
      'psilocybin',
      'rugby inhalant',
      'marijuana edible',
      'weed edible',
      'mary jane',
    ],
  },
  {
    category: 'Alcohol & Liquor',
    terms: [
      'alcohol',
      'alcoholic',
      'liquor',
      'beer',
      'beers',
      'whiskey',
      'whisky',
      'vodka',
      'tequila',
      'rum',
      'gin',
      'brandy',
      'champagne',
      'red wine',
      'white wine',
      'wine bottle',
      'wine',
      'soju',
      'sake',
      'hard seltzer',
      'cocktail',
      'moonshine',
      'red horse',
      'san miguel beer',
      'san mig light',
      'tanduay',
      'emperador',
      'gsm blue',
      'fundador',
      'smirnoff',
      'hennessy',
      'jack daniels',
      'johnnie walker',
      'absolut vodka',
      'bacardi',
      'chivas regal',
      'alak',
    ],
  },
  {
    category: 'Tobacco & Vapes',
    terms: [
      'vape',
      'vapes',
      'vaping',
      'e-cig',
      'e-cigarette',
      'ecig',
      'disposable vape',
      'vape juice',
      'e-liquid',
      'eliquid',
      'pod mod',
      'vape pod',
      'nicotine',
      'cigarette',
      'cigarettes',
      'yosi',
      'tobacco',
      'cigar',
      'cigars',
      'marlboro',
      'winston cigarette',
      'juul',
      'relx',
      'flava vape',
      'shift vape',
      'geekbar',
      'elfbar',
      'hookah',
      'shisha',
      'snus',
      'iqos',
      'chewing tobacco',
      'smoking pipe',
    ],
  },
  {
    category: 'Weapons & Explosives',
    terms: [
      'gun',
      'guns',
      'firearm',
      'firearms',
      'pistol',
      'revolver',
      'rifle',
      'shotgun',
      'handgun',
      'glock',
      'ammo',
      'ammunition',
      'bullets',
      'bullet',
      'gunpowder',
      'knife',
      'knives',
      'balisong',
      'butterfly knife',
      'switchblade',
      'pocket knife',
      'combat knife',
      'hunting knife',
      'tactical knife',
      'dagger',
      'machete',
      'bolo knife',
      'katana',
      'sword',
      'brass knuckles',
      'knuckle duster',
      'taser',
      'stun gun',
      'pepper spray',
      'mace spray',
      'expandable baton',
      'nunchaku',
      'nunchucks',
      'crossbow',
      'bomb',
      'explosive',
      'explosives',
      'grenade',
      'fireworks',
      'firecracker',
      'firecrackers',
      'paputok',
      'dynamite',
      'molotov',
      'airsoft gun',
      'pellet gun',
      'bb gun',
      'weapon',
      'weapons',
    ],
  },
  {
    category: 'Dangerous & Hazardous Items',
    terms: [
      'poison',
      'cyanide',
      'rat poison',
      'hydrochloric acid',
      'sulfuric acid',
      'muriatic acid',
      'flammable gas',
      'propane tank',
      'butane canister',
      'tear gas',
      'chloroform',
      'toxic chemical',
      'fake id',
      'counterfeit money',
      'fake money',
      'card skimmer',
      'lockpick',
      'lock pick',
      'spy camera',
      'hidden camera',
    ],
  },
]

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeForScan(raw: string): string {
  let text = raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  for (const safe of SAFE_PHRASE_EXCLUSIONS) {
    text = text.replace(safe, ' ')
  }
  return text
}

function deobfuscateLeet(raw: string): string {
  return raw
    .replace(/@/g, 'a')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/\$/g, 's')
}

const COMPILED_RULES = MODERATION_RULES.map((rule) => ({
  category: rule.category,
  matchers: rule.terms.map((term) => ({
    term,
    regex: new RegExp(`(?:^|[^a-z0-9])${escapeRegex(term).replace(/\s+/g, '[\\s\\-_]+')}(?:$|[^a-z0-9])`, 'i'),
  })),
}))

export function checkProductSafety(input: {
  name: string
  description?: string
  category?: string
  condition?: string
}): ModerationResult {
  const combinedRaw = [input.name, input.description ?? '', input.category ?? '', input.condition ?? '']
    .filter(Boolean)
    .join(' · ')
  const clean = normalizeForScan(combinedRaw)
  const deobfuscated = deobfuscateLeet(clean)

  const categories = new Set<ProhibitedCategory>()
  const matchedKeywords = new Set<string>()

  for (const rule of COMPILED_RULES) {
    for (const matcher of rule.matchers) {
      if (matcher.regex.test(clean) || matcher.regex.test(deobfuscated)) {
        categories.add(rule.category)
        matchedKeywords.add(matcher.term)
      }
    }
  }

  const categoryList = [...categories]
  const keywordList = [...matchedKeywords]
  if (!keywordList.length) {
    return { blocked: false, categories: [], matchedKeywords: [], reason: '' }
  }

  const reason = `Blocked prohibited content (${categoryList.join(', ')}): matched ${keywordList
    .slice(0, 5)
    .map((k) => `"${k}"`)
    .join(', ')}.`

  return {
    blocked: true,
    categories: categoryList,
    matchedKeywords: keywordList,
    reason,
  }
}
