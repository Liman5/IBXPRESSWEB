// Second rapporteur Node. Le rapporteur standard imprime également chaque échec.
export default async function* collect(events) {
  const files = {};
  for await (const { type, data } of events) {
    if (
      !["test:pass", "test:fail"].includes(type) ||
      !data.file ||
      data.details?.type === "suite"
    )
      continue;
    const file = data.file
      .replaceAll("\\", "/")
      .split("/tests/")
      .pop()
      .replace(/^tests\//, "");
    const record = (files[file] ??= { pass: 0, fail: 0, skip: 0 });
    record[
      data.skip || data.todo ? "skip" : type === "test:pass" ? "pass" : "fail"
    ]++;
  }
  yield JSON.stringify(files, null, 2);
}
