const readFileTool = {
  name: "read_file",
  description: "Read a text file from the project and return its contents. Use it whenever the answer is in a file.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "Path relative to the project folder." },
    },
    required: ["path"],
  },
};

async function dispatch(name, args, { fs }) {
  if (name === readFileTool.name) return fs.read(args.path);
  return "Error: unknown tool " + name;
}
