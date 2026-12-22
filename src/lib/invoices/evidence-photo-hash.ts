import {createHash} from "node:crypto";
// Same source photo may legitimately support multiple issue lines; only reject repeated bytes within a single submission.
export function duplicateEvidencePhotos(photos:{bytes:Buffer}[]){
 const seen=new Set<string>();
 return photos.some(p=>{const digest=createHash("sha256").update(p.bytes).digest("hex");
  if(seen.has(digest))return true;seen.add(digest);return false;});
}
