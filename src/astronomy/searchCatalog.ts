import { deepCatalog, type DeepCode } from "./deepSky";
import { constellations } from "./skyNames";
import { ids, parentOf, specs } from "./systemData";
import { planetIds, type PlanetName } from "./planets";

type NamedStar = { key: string; name: string; code: string; mag: number };
type Destination =
    | { kind: "body"; id: number }
    | { kind: "deep"; code: DeepCode }
    | { kind: "star" | "region" | "galaxy" };
export type SearchItem = Destination & {
    key: string; name: string; detail: string; aliases: string[]; related?: string;
};

export function searchKey(text: string) {
    return text.toLowerCase().normalize("NFD").replace(/đ/g, "d").replace(/[^a-z0-9]/g, "");
}

export function buildCatalog(stars: NamedStar[]) {
    const english: Record<number,string> = { 3:"Earth", 9:"Pluto", 10:"Sun", 301:"Moon" };
    for (const name of Object.keys(planetIds) as PlanetName[]) english[planetIds[name]] = name;
    const rows: SearchItem[] = [];
    for (const id of ids) {
        const name = specs[id].name;
        const detail = id > 100 ? "Vệ tinh của " + specs[parentOf(id)].name :
            id === 10 ? "Ngôi sao" : id === 9 ? "Hành tinh lùn" : "Hành tinh";
        rows.push({ kind:"body", id, name, key:String(id), detail, aliases:[english[id] ?? ""] });
    }
    for (const [key,[latin,vi]] of Object.entries(constellations)) {
        rows.push({ kind:"region", key, name:vi + " (" + latin + ")", detail:"Chòm sao", aliases:[latin,vi] });
    }
    for (const item of deepCatalog) {
        const { code, name, alias } = item;
        rows.push({ kind:"deep", key:code, code, name:code + " · " + name, detail:
            (code === "M42" ? "Tinh vân" : code === "M45" ? "Cụm sao" : "Thiên hà") + " · " +
            item.mag.toLocaleString("vi-VN") + " mag", aliases:[name,alias] });
    }
    rows.push({ kind:"galaxy", key:"galaxy", name:"Tâm Ngân Hà", detail:"Dải Ngân Hà", aliases:["Milky Way","Dải Ngân Hà"] });
    for (const star of stars) {
        const [latin,vi] = constellations[star.code];
        rows.push({ kind:"star", key:star.key, name:star.name, detail:"Sao · " + vi + " · " +
            star.mag.toLocaleString("vi-VN") + " mag", aliases:star.name.split(/[()]/), related:searchKey(latin+vi) });
    }
    for (const row of rows) row.aliases = [...row.aliases, row.name, row.key].map(searchKey);
    return rows;
}

export function matchCatalog(catalog: SearchItem[], query: string) {
    const term = searchKey(query);
    if (!term) {
        const suggestions = ["Ori","M31","M42","star:Sirius","6","301","galaxy"];
        return suggestions.flatMap(key => catalog.filter(item => item.key === key))
            .concat(catalog.filter(item => !suggestions.includes(item.key)));
    }
    function rank(row: SearchItem) {
        if (row.aliases.includes(term)) return 0;
        if (row.aliases.some(word => word.startsWith(term))) return 1;
        if (row.aliases.some(word => word.includes(term))) return 2;
        return row.related?.includes(term) ? 3 : 4;
    }
    return catalog.filter(row => rank(row)<4).sort((a,b) => rank(a)-rank(b));
}
