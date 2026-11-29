import { describe, expect, it } from "vitest";
import { modelNameOf } from "./drop-zone";
import { checkFile } from "./upload";

/** Review C-38: a dropped file becomes a model named after it; `.ifczip` is accepted as the API and worker do. */
describe("the drop zone", () => {
  it("names a model after its file, without the extension", () => {
    expect(modelNameOf("Duplex_A.ifc")).toBe("Duplex_A");
    expect(modelNameOf("Structure v3.IFCZIP")).toBe("Structure v3");
    expect(modelNameOf(".ifc")).toBe(".ifc");
    expect(modelNameOf(`${"x".repeat(300)}.ifc`)).toHaveLength(200);
  });

  it("accepts .ifc and .ifczip, nothing else", () => {
    const file = (name: string) => ({ name, size: 10 }) as File;
    expect(checkFile(file("a.ifc"), undefined)).toBeNull();
    expect(checkFile(file("a.IFCZIP"), undefined)).toBeNull();
    expect(checkFile(file("a.zip"), undefined)).toBe("not_ifc");
    expect(checkFile(file("a.ifcxml"), undefined)).toBe("not_ifc");
  });
});
