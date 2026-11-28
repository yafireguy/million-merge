function setup(harness, { budget, report }) {
  const needed = ["read_file", "write_file"];

  harness.on("onRequest", (request) => {
    let biggest = "system";
    for (const part of ["system", "tools", "history", "latest"]) {
      if (request.tokens[part] > request.tokens[biggest]) biggest = part;
    }
    report(biggest);

    return { tools: request.tools.filter((t) => needed.includes(t.name)) };
  });
}
