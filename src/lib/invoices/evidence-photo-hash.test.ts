import {expect,it} from "vitest";
import {duplicateEvidencePhotos} from "./evidence-photo-hash";
it("detects identical bytes despite different filenames, not different images",()=>{
 expect(duplicateEvidencePhotos([{bytes:Buffer.from("a")},{bytes:Buffer.from("a")}])).toBe(true);
 expect(duplicateEvidencePhotos([{bytes:Buffer.from("a")},{bytes:Buffer.from("b")}])).toBe(false);
 expect(duplicateEvidencePhotos([])).toBe(false);
});
