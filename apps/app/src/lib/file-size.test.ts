import { describe, expect, it } from "vitest";
import { fileSizeParts, MB } from "./file-size";
import { checkFile, refusedMb } from "@/features/models/upload";

/** Review C-40: one MB (decimal, as the plan table) everywhere; small files in B or KB, never "0 MB". */
describe("file sizes", () => {
  it("reads a size in the unit a person would use", () => {
    expect(fileSizeParts(74)).toEqual({ value: 74, unit: "B", digits: 0 });            // S14: was "0 MB"
    expect(fileSizeParts(12_492)).toMatchObject({ value: 12.492, unit: "KB" });
    expect(fileSizeParts(99_999).unit).toBe("KB");
    expect(fileSizeParts(100_000)).toMatchObject({ value: 0.1, unit: "MB" });
    expect(fileSizeParts(65_078_748)).toMatchObject({ value: 65.078748, unit: "MB" }); // S10: was 62.06 (MiB)
    expect(fileSizeParts(2_500_000_000)).toMatchObject({ value: 2.5, unit: "GB" });
  });

  it("checks the plan's limit in decimal MB and states a refused size rounded up", () => {
    const file = (size: number) => ({ name: "a.ifc", size }) as File;
    expect(checkFile(file(50 * MB), 50)).toBeNull();
    expect(checkFile(file(50 * MB + 1), 50)).toBe("too_large");
    expect(checkFile(file(51 * 1024 * 1024), 50)).toBe("too_large");                   // 53.5 MB: MiB let it through
    expect(refusedMb(65_078_748)).toBe(65.1);
    expect(refusedMb(50 * MB + 1)).toBe(50.1);
    expect(refusedMb(50_100_000)).toBe(50.1);                                           // no float drift to 50.2
  });
});
