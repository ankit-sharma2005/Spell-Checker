/**
 * Builds public/dictionary.txt from two public word lists.
 *
 *  - google-10000-english/20k.txt      clean words ordered by web frequency
 *  - hermitdave/FrequencyWords en_50k  English subtitle corpus with raw counts
 *
 * The merged file is ordered by descending count, so line order is the
 * frequency rank the app uses for candidate ranking.
 */
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OUTPUT = resolve(dirname(fileURLToPath(import.meta.url)), "../public/dictionary.txt");
const BASE_URL =
  "https://raw.githubusercontent.com/first20hours/google-10000-english/master/20k.txt";
const FREQUENCY_URL =
  "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt";

/** Contractions are everywhere in prose but missing from both corpora. */
const CONTRACTIONS = `don't won't can't isn't aren't wasn't weren't hasn't haven't hadn't
doesn't didn't couldn't wouldn't shouldn't mustn't needn't i'm i've i'll i'd you're you've
you'll you'd he's he'll he'd she's she'll she'd it's it'll it'd we're we've we'll we'd
they're they've they'll they'd that's that'll that'd there's there'll there'd here's
where's what's what'll what'd who's who'll who'd how's when's why's let's o'clock ma'am
y'all`.split(/\s+/);

const WORD_PATTERN = /^[a-z]+(?:'[a-z]+)*$/;
const MAX_WORDS = 60000;

/**
 * Correct words only. Both corpora are scraped from unedited web and subtitle
 * text, so they carry famous misspellings; keeping those would make the checker
 * accept the very errors it is meant to catch.
 */
const BLOCKLIST = new Set(
  `teh alot alotof recieve recieved recieving seperate seperated seperately seperation
  definately definatly occured occuring occurance occassion writting writen wriiten
  thier becuase becasue wich agian beleive beleived freind freinds wierd acomodate
  acommodate accomodate untill sucess sucessful succesful succesfully embarass
  embarassed exagerate existance goverment harrass independant knowlege maintainance
  maintenence neccessary necesary noticable posession priviledge publically
  questionaire realy recomend reccomend refered religous rythm sieze similair speach
  supercede temperture tendancy threshhold tommorow tommorrow unfortunatly vaccum
  vehical wether fourty foriegn familar enviroment enviromental grammer hieght
  immediatly intrest liesure millenium mispell mispelled misspeled paralell persistant
  probaly probally refrence restaurent restaraunt saftey scedule shedule similiar
  strenght supress suprised suprise truely unecessary vegatables volentary wellcome
  wheather whcih withdrawl woudl calender catagory changable commited concensus
  diffrent dissapear dillema enterance equiptment excercise familliar febuary garantee
  gaurd jewelery libary neice oposing passtime peice sugest sugested sugestion
  langauge languge lauguage matrics unfamilliar familliar arguement assasin beggining
  bizness buisness cheif comming concious definate developement diferent dilemna
  dissapoint embarassing famillies flourescent fuction guidlines hight januaryy
  knowledgable liason libary medeval neccessarily negociate ocassion oportunity
  paralel particularily peice performence personel pharoah posess priveledge proffesional
  promiss pronounciation prufe quater questionnairre reciept recomendation referance
  relevent remeber reparature resturant seperatly siezed simmilar sincerly somthing
  stategy strenghten succesfull suceed sumary surprize techique therfore thorugh
  tommoroww tounge transfered truley twelth underate untilll vehicale
  wether whereever wierdly withdrawel wroet yeild`
    .split(/\s+/)
    .filter(Boolean),
);

function keep(word) {
  if (word.length > 20) return false;
  if (word.length === 1) return word === "a" || word === "i";
  return WORD_PATTERN.test(word);
}

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} responded with ${response.status}`);
  return response.text();
}

const counts = new Map();

const frequencySource = await fetchText(FREQUENCY_URL);
for (const line of frequencySource.split("\n")) {
  const [word, count] = line.trim().split(/\s+/);
  if (!word || !count) continue;
  const clean = word.toLowerCase();
  if (!keep(clean) || BLOCKLIST.has(clean)) continue;
  counts.set(clean, Number(count) || 0);
}

const baseSource = await fetchText(BASE_URL);
baseSource.split("\n").forEach((line, index) => {
  const word = line.trim().toLowerCase();
  if (!keep(word) || BLOCKLIST.has(word)) return;
  const synthetic = 50000 - index;
  counts.set(word, Math.max(counts.get(word) ?? 0, synthetic));
});

for (const word of CONTRACTIONS) {
  if (word) counts.set(word, Math.max(counts.get(word) ?? 0, 300000));
}

const ordered = [...counts.entries()]
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  .slice(0, MAX_WORDS);

writeFileSync(OUTPUT, ordered.map(([word, count]) => `${word}\t${count}`).join("\n") + "\n");
console.log(`Wrote ${ordered.length} words to ${OUTPUT}`);
