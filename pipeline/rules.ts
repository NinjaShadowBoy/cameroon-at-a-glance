/**
 * Keyword rules standing in for the AI classifier. Cautious by design:
 * no match or mixed signals -> neutral; accusations and sensitive topics -> held for review.
 */
import type { Lane } from '../shared/types'
import { norm } from './common'

const RELEVANT = /(?<![a-z])(?:camero|kamerun|douala|yaounde|bamenda|buea|bafoussam|garoua|maroua|limbe\b|kribi|ngaoundere|bertoua|ebolowa|kumba|edea\b|nkongsamba|dschang|foumban|adamaoua|adamawa|mfoundi|wouri|ambazoni|anglophone|biya\b|minrex|minsante|minesec|camtel|snh\b|sonara|eneo\b|camair|fecafoot|indomitable|lions?\sindomptables|bamileke|bakassi|olembe|japoma|crtv|cemac|beac\b|elecam|conac\b|mrc\b|rdpc|cpdm)/

/** Accusation, crime, security and other topics a person must approve first. */
export const HOLD: Record<string, RegExp> = {
  'accusation or crime': /(?<![a-z])(?:accus|arrest|arret[ea]?\b|interpell|escroc|corrupt|detourn|embezzl|fraud|brib|pot-de-vin|meurtr|murder|assassin|proces\b|trial\b|tribunal|court\b|condamn|convict|sentenc|prison|jail|garde\sa\svue|custody|inculp|charged|suspect|soupconn|vol\b|voleur|thief|theft|robber|braqu|scandal|plainte|lawsuit|sued|enlev|kidnap|abduct|poursuiv|detention|detenu|detain|blanchi|launder|trafi|complic|mandat\sd|enquete\sjudic|denonc|leaked|fake\b|faux\b|imposteur|charlatan)/,
  'sexual offence or minors': /(?<![a-z])(?:viol(?:s|e|ee|eur|ation)?\b|rape|sexu|pedoph|incest|mineure?|nude|sextape|girl|schoolgirl|fillette)/,
  'security or armed groups': /(?<![a-z])(?:ambazon|separat|secession|terroris|boko|iswap|amba\b|gunm|armed\b|hommes\sarmes|attack|attaqu|attentat|bomb|ied\b|soldat|soldier|militaire|military|armee\b|army\b|troops|gendarm|rebels?|insurg|clash|massacr)/,
  'deaths': /(?<![a-z])(?:mort(?:s|e|el|elle|elles)?\b|deces|deced|tue[es]{0,2}\b|dead\b|death|dies\b|died|killed|kills|killing|perd\sla\svie|funer|obseq|deuil|mourn|cadavre|corpse|victim|drame|tragedi|tragique|bousculade|stampede|crush\b|noyad|drown|inhum|burial|suicid)/,
  "president's health or family": /(?<![a-z])(?:(?:sante|etat\sde\ssante|hospitalis)\w*.{0,30}biya|biya.{0,30}(?:sante|hospitalis|health|hospital)|(?:franck|brenda|chantal)\sbiya)/,
  'election results': /(?<![a-z])(?:resultats?\s(?:de\sla\s|des?\s)?(?:presidentiel|election|legislat|municip)|election\sresults?|hold-up\selectoral|rigg)/,
  'ethnic or religious tension': /(?<![a-z])(?:tribalis|ethni|xenophob|sorcell|sorcier|witch)/,
  'private life': /(?<![a-z])(?:divorc|cocu|infidel|enceinte|pregnan|amant|maitresse|grossesse|adulter)/
}

const NEG = /(?<![a-z])(?:kill(?:s|ed|ing)?\b|dead\b|die[ds]\b|deaths?\b|morts?\b|deces|deced|tue(?:s|e|es)?\b|attack|attaqu|attentat|bousculade|crush\b|stampede|murder|meurtr|kidnap|enlev|massacr|accident|incend|fire\b|inondation|flood|eboulement|landslide|effondr|collaps|epidemi|cholera|mpox|outbreak|crise|crisis|penurie|shortage|coupures?|delestage|blackout|outage|greve|strike\b|hausse\sdes\sprix|inflation|dette|debt|suspen|interdi\w*|ban(?:s|ned)?\b|menace|threat|echec|fail|defait|elimin(?:e|ated)|pertes?\b|losses|danger|insecur|pollution|deforest|chomage|unemploy|retard|delay|impay|unpaid|famine|hunger|malnutri|deplac(?:es|ement\sforc)|displac|refugee\scrisis|expuls|evict|demoli|dissol|shutdown|colere|protest|manifest\w*\scontre|famines?|crash|injur|bless(?:e|es)\b|destroy|detrui|explos|drought|secheresse|locust|ravag)/
const POS = /(?<![a-z])(?:decroch|free\s(?:medical|consult)|inaugur|rempor(?:te|tent)|gagn(?:e|ent)\b|win(?:s|ner|ners)?\b|won\b|victoire|victory|champion|medaill|medal|prix\b(?!\sdu|\sdes|\sde)|award|laureat|laureate|distinction|distingu|honou?red|innov|invent(?:e|ion|or|eur)|decouverte|discover|breakthrough|exploit|record\b|reussi|success|scholarship|bourse|boursier|don\sde|donat|offers?|financement|funding|grant\b|lance(?:s|ment)?\b|launch|open(?:s|ed|ing)\b|ouverture|ouvre|creat(?:es|ion)|croissance|growth|investi|electrif|qualif|vaccin|gueri|cured|liber(?:e|es)\b|releas\w*\sfrom|peace\b|paix\b|graduat|diplome|excellence|best\b|meilleur|renov|rehabilit|modernis|embauch|recrut|recruit|jobs\b|nouveau\spont|new\sbridge|reopen|rouvr|world\sheritage|patrimoine)/

const CATEGORIES: [string, RegExp][] = [
  ['sport', /(?<![a-z])(?:foot|can\b|afcon|lions|lionnes|match\b|coupe\b|cup\b|stade|stadium|fecafoot|boxe|boxing|ufc|nba|athlet|olympi|championnat|league|sport)/],
  ['science', /(?<![a-z])(?:recherch|research|scien|scholar|universit|ingenieur|engineer|phd\b|doctorat|innov|invent|laborat|satellite|robot|intelligence\sartific)/],
  ['health', /(?<![a-z])(?:sante\b|health|hospital|hopital|vaccin|epidem|cholera|mpox|malaria|paludisme|sida\b|hiv\b|medecin|doctor|medic|maladie|disease)/],
  ['education', /(?<![a-z])(?:ecole|school|enseignant|teacher|eleves?|student|etudiant|baccalaur|gce\b|exam|campus|education)/],
  ['disaster', /(?<![a-z])(?:accident|incend|fire\b|flood|inondation|eboulement|landslide|bousculade|crush\b|stampede|crash|explos|effondr|collaps)/],
  ['conflict', /(?<![a-z])(?:ambazon|separat|boko|iswap|armee|army|soldat|soldier|attack|attaqu|crise\sanglophone|anglophone\scrisis|terroris)/],
  ['economy', /(?<![a-z])(?:econom|banque|bank|fcfa\b|cfa\b|milliard|million|marche\b|market|entreprise|company|invest|budget|prix\b|prices?|petrole|oil\b|gaz\b|cacao|cocoa|coffee|export|import|douane|impot|tax|dette|debt|port\b|loan)/],
  ['infrastructure', /(?<![a-z])(?:route\b|roads?|pont\b|bridge|barrage\b|dam\b|electri|eneo\b|water|camwater|autoroute|highway|railway|aeroport|airport|chantier)/],
  ['culture', /(?<![a-z])(?:music|musi\w*|concert|film|cinema|festival|artist|album|chanson|song|book|livre\b|culture|patrimoine|heritage|miss\b|theatre)/],
  ['diaspora', /(?<![a-z])(?:diaspora|etranger|abroad|visa\b|migrant|france\b|canada|germany|allemagne)/],
  ['justice', /(?<![a-z])(?:justice|tribunal|court\b|proces\b|arrest|avocat|lawyer|prison|police)/],
  ['politics', /(?<![a-z])(?:president|minist|gouvern|election|parti\b|party|parlement|senat|depute|decret|biya\b|mrc\b|rdpc|cpdm|opposition|politi|maire|mayor)/]
]

const NATIONAL = /(?<![a-z])(?:president|minist|gouvern|national|cameroon|camerou|cemac|fecafoot|decret)/
const WORLD = /(?<![a-z])(?:onu\b|united\snations|fmi\b|imf\b|world\sbank|banque\smondiale|fifa|unesco|african\sunion|international)/

const words = (r: RegExp, t: string) => [...new Set([...t.matchAll(new RegExp(r.source, 'g'))].map(m => m[0].trim()))].sort()

export const relevant = (title: string, lead = '') => RELEVANT.test(norm(`${title} ${lead}`))

export function holdReasons(title: string, lead = '') {
  const t = norm(`${title} ${lead}`)
  return Object.entries(HOLD).filter(([, r]) => r.test(t)).map(([k]) => k)
}

export function category(title: string, lead = '') {
  for (const text of [norm(title), norm(lead)])
    for (const [k, r] of CATEGORIES) if (r.test(text)) return k
  return 'society'
}

/** The title decides; a mixed, silent or questioning title is neutral. */
export function lane(title: string): { side: Lane, words: string[] } {
  const t = norm(title), p = words(POS, t), n = words(NEG, t)
  const side = title.trim().endsWith('?') ? 'neutral' : p.length && !n.length ? 'positive' : n.length && !p.length ? 'negative' : 'neutral'
  return { side, words: [...p, ...n] }
}

export function scope(title: string, lead = '') {
  const t = norm(`${title} ${lead}`)
  return WORLD.test(t) ? 9 : NATIONAL.test(t) ? 5 : 0
}
