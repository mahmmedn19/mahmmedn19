// Node 22+, no dependencies. Count only data visible on the public GitHub profile.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const owner = "mahmmedn19";
const output = process.argv[2] || "generated";
const headers = { "User-Agent": owner + "-profile" };
const read = async (url, json = true) => {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers: json && process.env.GITHUB_TOKEN
      ? { ...headers, Authorization: "Bearer " + process.env.GITHUB_TOKEN }
      : headers,
  });
  if (!res.ok) throw new Error(url + " returned " + res.status);
  return json ? res.json() : res.text();
};

const api = "https://api.github.com/users/" + owner;
const [user, calendar] = await Promise.all([
  read(api),
  read("https://github.com/users/" + owner + "/contributions", false),
]);
// GitHub's rendered profile and its public API can show different totals.
// Prefer the number visitors actually see. Fall back to the API if the markup changes.
const profile = await read("https://github.com/" + owner, false).catch(() => "");
const followerLink = profile.split("?tab=followers\"")[1]?.split("</a>")[0] ?? "";
const displayCount = followerLink.match(/<span\b[^>]*>\s*([\d,]+)\s*<\/span>/i);
const followers = displayCount ? Number(displayCount[1].replaceAll(",", "")) : user.followers;

const matches = calendar.match(/([\d,]+)\s+contributions?\s+in the last year/i);
if (!matches) throw new Error("Public contribution calendar unavailable. Keeping the previous card.");
const year = Number(matches[1].replaceAll(",", ""));
const repositories = [];
for (let page = 1; ; page++) {
  const batch = await read(api + "/repos?type=owner&sort=full_name&per_page=100&page=" + page);
  repositories.push(...batch.filter(r => !r.private && r.owner.login === owner));
  if (batch.length < 100) break;
}
if (repositories.length !== user.public_repos || !repositories.length ||
    ![followers, year].every(Number.isSafeInteger)) throw new Error("Incomplete GitHub data");

const original = repositories.filter(r => !r.fork);
const stars = original.reduce((sum, repo) => sum + repo.stargazers_count, 0);
const counts = new Map();
for (const repo of original) {
  if (repo.language) counts.set(repo.language, (counts.get(repo.language) || 0) + 1);
}
const palette = { Kotlin: "#b893ff", Java: "#ff9b64", Dart: "#43d5ec", TypeScript: "#79b8ff", JavaScript: "#ffdf67", Python: "#85d3a9" };
const langs = [...counts].sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0]));
if (langs.length > 4) langs.push(["Other", langs.splice(3).reduce((sum,[,n]) => sum+n,0)]);
const total = langs.reduce((sum,[,n]) => sum+n,0);
if (!total) throw new Error("No language data");

const metrics = [
  ["Contributions", year, "#57e2ac", "M2 12h5l3-8 4 16 3-8h5"],
  ["Public repos", user.public_repos, "#83baff", "M19 17H7a3 3 0 0 0 0 6h12V17ZM4 20V5a3 3 0 0 1 3-3h12v15M8 6h6"],
  ["Stars earned", stars, "#ffd077", "M12 2l3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5 1.2-7-5-5 7-1Z"],
  ["Followers", followers, "#cf9fff", "M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 3.3a4 4 0 0 1 0 7.4 M22 21v-2a4 4 0 0 0-3-3.9"],
];
const esc = s => String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const text = (x,y,value,size,fill="#f5f7fb",weight=500,align="start") =>
  `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" text-anchor="${align}">${esc(value)}</text>`;
function card(small) {
  const [w,h,cols,offset] = small ? [420,368,2,216] : [880,244,4,118];
  const aria = metrics.map(([name,count]) => name + " " + count).join(", ");
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Segoe UI,Arial,sans-serif" role="img">`,
    `<title>${esc(aria)}</title>`,
    '<desc>Contributions in the last year. Stars and primary languages count owned public repositories excluding forks. Repositories with no primary language are omitted from the language bar.</desc>',
    '<defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#1b212e"/><stop offset="1" stop-color="#12161e"/></linearGradient></defs>',
    `<rect width="${w}" height="${h}" rx="18" fill="url(#bg)"/>`,
  ];
  const per = (w-24)/cols;
  metrics.forEach(([name,n,color,d],i) => {
    const x = 12 + (i%cols+.5)*per;
    const y = 12 + Math.floor(i/cols)*100;
    if(i%cols) out.push(`<path d="M${x-per/2} ${y+16}v60" stroke="#394252"/>`);
    const count = n.toLocaleString("en-US");
    const start = x - (39 + count.length*20)/2;
    out.push(`<g transform="translate(${start} ${y+25})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></g>`);
    out.push(text(start+36, y+49, count, 36, "#f9fafb", 700));
    out.push(text(x,y+77,name,17,"#d7dce7",500,"middle"));
  });
  const pad = small?20:30;
  out.push(`<path d="M${pad} ${offset}H${w-pad}" stroke="#394252"/>`);
  out.push(text(pad,offset+32,"Primary languages",small?17:19,"#f6f8fa",650));
  out.push(text(w-pad,offset+32,total+" original repos",small?14:16,"#b4bfce",500,"end"));
  const span = w-2*pad;
  out.push(`<clipPath id="bar"><rect x="${pad}" y="${offset+48}" rx="6" width="${span}" height="12"/></clipPath>`);
  let left=pad;
  const legendCols = small ? 2 : langs.length;
  langs.forEach(([lang,n],i) => {
    const color = palette[lang] || ["#b893ff","#79b8ff","#7ee7a6","#ffcf74"][i];
    const width = span*n/total;
    out.push(`<rect clip-path="url(#bar)" x="${left}" y="${offset+48}" width="${width-(i+1<langs.length?2:0)}" height="12" fill="${color}"/>`);
    left += width;
    const x = pad + i%legendCols*(span/legendCols), y = offset+94 + Math.floor(i/legendCols)*29;
    out.push(`<circle cx="${x+6}" cy="${y-6}" r="5.5" fill="${color}"/>`);
    out.push(text(x+20,y,lang+"  "+(100*n/total).toFixed(1)+"%",small?15:17,"#e2e8f0",600));
  });
  out.push("</svg>");
  return out.join("\n")+"\n";
}

await mkdir(output,{recursive:true});
await Promise.all([false,true].map(small =>
  writeFile(join(output, small ? "mobile.svg" : "overview.svg"), card(small))
));
console.log({ year, repos:user.public_repos, stars, followers, langs });
