import defaults from "../data/marketing.json" with { type: "json" };
import { BookingError } from "./booking-policy.ts";
import { SOCIAL_PLATFORMS, socialUrlError } from "./social-links.ts";
import { validateOpening, openingDraft, validDate, openingActive, revealDate, type Opening } from './opening.ts';
import { validateHeroCarousel, stampHeroSlides, type HeroCarousel } from './hero-slides.ts';

type Pair={de:string;en:string};
export type MarketingContent={storyTiles:Array<{id:string;image:string;title:Pair;text:Pair;show:boolean}>;favourites:{enabled:boolean;eyebrow:Pair;heading:Pair;dishIds:string[]};opening:Opening;announcement:{enabled:boolean;de:string;en:string;link:string};heroCarousel:HeroCarousel;hero:{type:"image";image:string;video:null;poster:string};demoMedia:{notice:Pair;videos:Array<{title:Pair;source:string;url:string;poster:string}>;gallery:Array<{label:Pair;source:string;url:string;image:string;isAiGenerated:boolean}>};social:{instagram:{url:string;handle:string};facebook:{url:string;handle:string};youtube:{url:string;handle:string};tiktok:{url:string;handle:string}};events:Array<{id:string;title:Pair;summary:Pair;teaser:Pair;showOnHome:boolean;date:string;time:string;image:string;featured:boolean;published:boolean;bookingMode?:"online"|"contact"}>};
const pair=(value:any,label:string,max:number,fallback="")=>typeof value==="string"?{de:text(value,label,max),en:text(fallback||value,`Englisch: ${label}`,max)}:{de:text(value?.de,label,max),en:text(value?.en||value?.de||fallback,`Englisch: ${label}`,max)};
const text = (value: unknown, label: string, max: number) => {
  if (typeof value !== "string") throw new BookingError(400,"INVALID_CONTENT",`${label} fehlt.`);
  const clean = value.trim().normalize("NFC");
  if (!clean || clean.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(clean)) throw new BookingError(400,"INVALID_CONTENT",`${label} ist ungültig.`);
  return clean;
};
const url = (value: unknown, label: string, allowHash = false) => {
  const clean = text(value,label,1000);
  if (allowHash && clean === "#") return clean;
  if (clean.startsWith("/") && !clean.startsWith("//")) return clean;
  try { const parsed = new URL(clean); if (["https:","http:"].includes(parsed.protocol)) return clean; } catch {}
  throw new BookingError(400,"INVALID_URL",`${label} muss eine sichere Webadresse sein.`);
};
const slug = (value: unknown) => {
  const clean=text(value,"Event-ID",80);
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(clean))throw new BookingError(400,"INVALID_CONTENT","Die Event-ID darf nur Kleinbuchstaben, Zahlen und Bindestriche enthalten.");
  return clean;
};
// Photo tiles of the homepage story section. The defaults are the tiles the site showed before they became editable.
const defaultStoryTiles=[
  {id:"warmth",image:"/samples/interior-evening.webp",title:{de:"Tacos, Fajitas, Nachos.",en:"Tacos, fajitas, nachos."},text:{de:"Klassiker der mexikanischen Küche, neu interpretiert.",en:"Classic Mexican cooking, reinterpreted."},show:true},
  {id:"terrace",image:"/samples/terrace-lights.webp",title:{de:"Abends draußen.",en:"Evenings outside."},text:{de:"",en:""},show:true},
  // The day and evening renders are AI images. They stay hidden until real photos replace them (no AI building images on the site).
  {id:"day",image:"/gallery-ai/gallery-ai-07.jpg",title:{de:"Bailamos am Tag.",en:"Bailamos by day."},text:{de:"",en:""},show:false},
  {id:"evening",image:"/gallery-ai/gallery-ai-08-evening.jpg",title:{de:"Bailamos am Abend.",en:"Bailamos by evening."},text:{de:"",en:""},show:false},
];
function storyTilesOf(value:any){const list=Array.isArray(value)?value:defaultStoryTiles;return list.slice(0,6).map((tile:any,index:number)=>({id:String(tile?.id||`tile-${index}`).replace(/[^a-zA-Z0-9-]/g,"-").slice(0,40),image:url(tile?.image||"/table-terrace.webp","Kachelbild"),title:pair(tile?.title,"Kachel-Titel",80,"Title"),text:{de:typeof tile?.text?.de==="string"&&tile.text.de.trim()?text(tile.text.de,"Kachel-Text (DE)",160):"",en:typeof tile?.text?.en==="string"&&tile.text.en.trim()?text(tile.text.en,"Kachel-Text (EN)",160):""},show:tile?.show!==false}))}
// "Unsere Lieblinge" on the homepage: heading text and up to three chosen dishes (empty = use the featured dishes).
function favouritesOf(value:any){return {enabled:value?.enabled!==false,eyebrow:pair(value?.eyebrow||"Aus unserer Küche","Kleine Überschrift",60,"From our kitchen"),heading:pair(value?.heading||"Unsere Lieblinge.","Überschrift",60,"House favourites."),dishIds:Array.isArray(value?.dishIds)?value.dishIds.map((id:unknown)=>String(id)).slice(0,3):[]}}
export function validateMarketingContent(value: unknown): MarketingContent {
  if(!value||typeof value!=="object"||Array.isArray(value))throw new BookingError(400,"INVALID_CONTENT","Ungültige Inhalte.");
  const v=value as Record<string,any>, social=v.social||{}, media=v.demoMedia||{};
  if(!Array.isArray(v.events)||v.events.length>50||!Array.isArray(media.gallery)||media.gallery.length>60||!Array.isArray(media.videos)||media.videos.length>30)throw new BookingError(400,"INVALID_CONTENT","Zu viele oder ungültige Inhalte.");
  const ids=new Set<string>();
  const events=v.events.map((event:Record<string,any>)=>{
    const id=slug(event.id);if(ids.has(id))throw new BookingError(400,"DUPLICATE_EVENT","Event-IDs müssen eindeutig sein.");ids.add(id);
    const date=event.date===''&&!event.published?'':text(event.date,"Event-Datum",10),time=event.time===''&&!event.published?'':text(event.time,"Event-Uhrzeit",5);
    if((date&&!validDate(date))||(time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))throw new BookingError(400,"INVALID_CONTENT","Bitte Datum und Uhrzeit des Events prüfen.");
    const teaser=(value:unknown,label:string)=>typeof value==="string"&&value.trim()?text(value,label,140):"";return {id,title:{de:text(event.title?.de,"Event-Titel",120),en:text(event.title?.en||event.title?.de,"Englischer Event-Titel",120)},summary:{de:text(event.summary?.de,"Event-Beschreibung",1200),en:text(event.summary?.en||event.summary?.de,"Englische Event-Beschreibung",1200)},teaser:{de:teaser(event.teaser?.de,"Kurztext (DE)"),en:teaser(event.teaser?.en,"Kurztext (EN)")},showOnHome:event.showOnHome!==false,date,time,image:url(event.image,"Event-Bild"),featured:event.featured===true,published:event.published===true,bookingMode:event.bookingMode==="contact"?"contact":"online"};
  });
  if(v.opening===undefined&&!ids.has('bailamos-opening')&&events.length<50)events.unshift(openingDraft());
  return {
    storyTiles:storyTilesOf(v.storyTiles),
    favourites:favouritesOf(v.favourites),
    opening:validateOpening(v.opening),
    announcement:{enabled:v.announcement?.enabled===true,de:text(v.announcement?.de||"Keine Ankündigung","Ankündigung",180),en:text(v.announcement?.en||v.announcement?.de||"No announcement","Englische Ankündigung",180),link:text(v.announcement?.link||"/events","Ankündigungslink",300)},
    heroCarousel:validateHeroCarousel(v.heroCarousel),
    hero:{type:"image",image:text(v.hero?.image||"/table-terrace.webp","Hero-Bild",1000),video:null,poster:text(v.hero?.poster||v.hero?.image||"/table-terrace.webp","Hero-Poster",1000)},
    demoMedia:{notice:pair(media.notice||"Eigene Medien von Bailamos.","Medienhinweis",300,"Bailamos media."),videos:media.videos.map((item:Record<string,any>)=>({title:pair(item.title,"Videotitel",120),source:text(item.source||"Bailamos","Videoquelle",80),url:url(item.url,"Video-Link"),poster:url(item.poster,"Video-Poster")})),gallery:media.gallery.map((item:Record<string,any>)=>({label:pair(item.label,"Bildtitel",100),source:text(item.source||"Bailamos","Bildquelle",80),url:url(item.url||item.image,"Bild-Link"),image:url(item.image,"Bildadresse"),isAiGenerated:item.isAiGenerated===true}))},
    social:{instagram:{url:url(social.instagram?.url||"#","Instagram-Link",true),handle:text(social.instagram?.handle||"@bailamos_waldcafe","Instagram-Name",80)},facebook:{url:url(social.facebook?.url||"#","Facebook-Link",true),handle:text(social.facebook?.handle||"Bailamos Waldcafé","Facebook-Name",80)},youtube:{url:url(social.youtube?.url||"https://www.youtube.com/channel/UCOix77VvOuExvfUWhey8sWw","YouTube-Link",true),handle:text(social.youtube?.handle||"Bailamos Waldcafé","YouTube-Name",80)},tiktok:{url:url(social.tiktok?.url||"https://www.tiktok.com/@bailamos.waldcafe","TikTok-Link",true),handle:text(social.tiktok?.handle||"@bailamos.waldcafe","TikTok-Name",80)}},events,
  } as MarketingContent;
}
export async function getMarketingContent(db?:D1Database):Promise<{content:MarketingContent;version:number;source:"saved"|"default"}> {
  if(!db)return {content:validateMarketingContent(defaults),version:0,source:"default"};
  try{const row=await db.prepare("SELECT content_json,version FROM marketing_content WHERE id = 'primary'").first<{content_json:string;version:number}>();if(!row)return {content:validateMarketingContent(defaults),version:0,source:"default"};return {content:validateMarketingContent(JSON.parse(row.content_json)),version:row.version,source:"saved"};}
  catch(error){console.error("Marketing content unavailable",error);return {content:validateMarketingContent(defaults),version:0,source:"default"};}
}
// Placeholder wording must not reach the public site. Checked on save only, so a row saved before this rule still loads.
const PLACEHOLDER_TEXT=/werden (nach Bestätigung )?ergänzt|wird (nach Bestätigung )?ergänzt|Termin, Uhrzeit und Programm|will be added once confirmed|to be confirmed|TODO/i;
export function placeholderErrors(content:MarketingContent){
  const found:string[]=[];
  for(const event of content.events)for(const field of ['title','summary','teaser'] as const)for(const lang of ['de','en'] as const){const text=(event as any)[field]?.[lang]??'';if(text&&PLACEHOLDER_TEXT.test(text))found.push(`${event.title.de||event.id}: ${field} (${lang})`)}
  return found;
}
export async function saveMarketingContent(db:D1Database,value:unknown,expectedVersion:number){
  const content=validateMarketingContent(value),stamp=new Date().toISOString();
  const problems=placeholderErrors(content);
  if(problems.length)throw new BookingError(400,"PLACEHOLDER_TEXT",`Bitte Platzhalter-Text ersetzen, bevor Sie speichern: ${problems.join("; ")}`);
  // Hero slide timestamps are set here, not by the browser: createdAt stays, updatedAt changes with the slide.
  const previous=expectedVersion>0?await db.prepare("SELECT content_json FROM marketing_content WHERE id = 'primary'").first<{content_json:string}>().catch(()=>null):null;
  let previousSlides:HeroCarousel["slides"]=[];
  try{previousSlides=previous?validateHeroCarousel(JSON.parse(previous.content_json).heroCarousel).slides:[]}catch{previousSlides=[]}
  content.heroCarousel.slides=stampHeroSlides(previousSlides,content.heroCarousel.slides,stamp);
  for(const platform of SOCIAL_PLATFORMS){const problem=socialUrlError(platform.id,content.social[platform.id].url);if(problem)throw new BookingError(400,"INVALID_SOCIAL_URL",`${platform.label}: ${problem}`)}
  if(expectedVersion===0){try{await db.prepare("INSERT INTO marketing_content (id,content_json,version,updated_at) VALUES ('primary',?,1,?)").bind(JSON.stringify(content),stamp).run();return {content,version:1}}catch(error){if(!String(error).includes("UNIQUE"))throw error;}}
  const result=await db.prepare("UPDATE marketing_content SET content_json = ?,version = version + 1,updated_at = ? WHERE id = 'primary' AND version = ?").bind(JSON.stringify(content),stamp,expectedVersion).run();
  if(!result.meta.changes)throw new BookingError(409,"STALE_CONTENT","Die Inhalte wurden inzwischen geändert. Bitte laden Sie sie neu.");
  return {content,version:expectedVersion+1};
}
// Site lock status for the admin banner. "locked" follows the same rule as the middleware,
// including "two calendar days before the opening date" when automatic release is on.
export function siteStatus(content:MarketingContent,now=new Date()){
  const {enabled,autoReveal,openingDate}=content.opening;
  return {locked:openingActive(content.opening,now),enabled,autoReveal,openingDate,revealDate:autoReveal?revealDate(openingDate):''};
}
// Locks or releases the site by changing only opening.enabled on the saved content,
// so unpublished edits in other sections are never published along with it. Retries if another save lands first.
export async function setSiteLock(db:D1Database,enabled:unknown){
  if(typeof enabled!=="boolean")throw new BookingError(400,"INVALID_LOCK","Ungültiger Sperrstatus.");
  for(let attempt=0;attempt<3;attempt++){
    const current=await getMarketingContent(db),content=structuredClone(current.content);
    content.opening.enabled=enabled;
    try{const saved=await saveMarketingContent(db,content,current.version);return{...siteStatus(saved.content),version:saved.version,previousVersion:current.version}}
    catch(error){if(!(error instanceof BookingError&&error.code==="STALE_CONTENT"))throw error}
  }
  throw new BookingError(409,"STALE_CONTENT","Die Inhalte wurden gerade geändert. Bitte erneut versuchen.");
}
