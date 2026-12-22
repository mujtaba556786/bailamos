import { NextResponse, type NextRequest } from 'next/server';
import { env } from 'cloudflare:workers';
import { getMarketingContent } from './lib/marketing-content.ts';
import { openingActive } from './lib/opening.ts';
import { resizeImage } from './lib/image-resize.ts';
import { aliasRedirect, campaignRedirect } from './lib/campaign-redirects.ts';

const securityHeaders={
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'SAMEORIGIN',
  'Referrer-Policy':'strict-origin-when-cross-origin',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()',
  'Strict-Transport-Security':'max-age=31536000; includeSubDomains',
  // Enforced since 13 Nov 2026 (a scan of every page, with and without analytics consent, found no violations on the live site).
  // Scripts: only this site, Google Tag Manager and the Google Ads / Meta Pixel tags it loads (after consent).
  // connect-src follows Google's CSP guide for Ads conversion + Conversion Linker (google.com, google.<TLD> = .de, pagead2). 'unsafe-inline' is still needed for the framework's inline scripts;
  // nonces would remove it later. Images and videos may come from any https address, because the admin accepts
  // external image and video links; that does not allow running code.
  'Content-Security-Policy':[
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://connect.facebook.net https://www.googleadservices.com https://googleads.g.doubleclick.net",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://www.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://*.google-analytics.com https://www.googletagmanager.com https://*.googletagmanager.com https://www.facebook.com https://connect.facebook.net https://www.google.com https://google.com https://www.google.de https://googleads.g.doubleclick.net https://www.googleadservices.com https://*.doubleclick.net https://pagead2.googlesyndication.com",
    "frame-src https://www.googletagmanager.com https://td.doubleclick.net",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; '),
};

export async function middleware(request:NextRequest){
  // Phone-sized images via Cloudflare (lib/image-resize.ts); falls back to the original when resizing is unavailable.
  const response=(await resizeImage(request))??await routeRequest(request);
  for(const [name,value] of Object.entries(securityHeaders))response.headers.set(name,value);
  // Only over https: on a local http preview this would rewrite every file to https and nothing would load.
  if(request.nextUrl.protocol==='https:')response.headers.set('Content-Security-Policy',`${securityHeaders['Content-Security-Policy']}; upgrade-insecure-requests`);
  // Administration, booking management and API responses must never appear in search results.
  if(isPrivatePath(request))response.headers.set('X-Robots-Tag','noindex, nofollow');
  return response;
}

const privatePathPattern=/^\/(en\/)?(admin|api|reservierungen)(\/|$)/;
function normalisedPath(request:NextRequest){return request.nextUrl.pathname.replace(/\/$/,'')||'/'}
function isPrivatePath(request:NextRequest){return privatePathPattern.test(normalisedPath(request))}
function isEnglishRequest(request:NextRequest){const path=normalisedPath(request);return path==='/en'||path.startsWith('/en/')||request.nextUrl.searchParams.get('lang')==='en'}

// Passes the request on and tells the layout which language to declare in <html lang>.
function passThrough(request:NextRequest){
  const headers=new Headers(request.headers);
  headers.set('x-bailamos-lang',isEnglishRequest(request)?'en':'de');
  return NextResponse.next({request:{headers}});
}

async function routeRequest(request:NextRequest){
  const path=request.nextUrl.pathname.replace(/\/$/,'')||'/';
  // Ad landing paths (e.g. /reservieren/weihnachten from the Christmas ad) → the reservation form, query kept.
  const campaign=campaignRedirect(request.nextUrl.pathname,request.nextUrl.search);
  if(campaign){const response=NextResponse.redirect(new URL(campaign,request.url),302);response.headers.set('Cache-Control','no-store');return response;}
  const alias=aliasRedirect(request.nextUrl.pathname,request.nextUrl.search);
  if(alias)return NextResponse.redirect(new URL(alias,request.url),301);
  // Keep administration, original assets and existing cancellation links accessible.
  if(path==='/admin'||path.startsWith('/admin/')||path.startsWith('/api/')||path.startsWith('/_')||/\.[a-z0-9]+$/i.test(path)||/^\/(en\/)?reservierungen\/[^/]+\/stornieren$/.test(path))return passThrough(request);
  const {content}=await getMarketingContent(env.DB);
  const active=openingActive(content.opening);
  const english=path==='/en'||path.startsWith('/en/')||request.nextUrl.searchParams.get('lang')==='en';
  if(active&&path!=='/opening'){
    const target=new URL('/opening',request.url);if(english)target.searchParams.set('lang','en');
    const response=NextResponse.redirect(target,307);response.headers.set('Cache-Control','no-store');return response;
  }
  if(!active&&path==='/opening'){const response=NextResponse.redirect(new URL(english?'/en':'/',request.url),307);response.headers.set('Cache-Control','no-store');return response;}
  const response=passThrough(request);response.headers.set('Cache-Control','no-store');return response;
}
