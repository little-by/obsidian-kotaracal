import test from "node:test";
import assert from "node:assert/strict";
import { DidaApi } from "../src/api";
import { newNote, readNote, updateNote, updateLinks, linkedId, descriptionSnapshot } from "../src/notes-format";

// Use the production codec with a simulated service. The plugin's default
// build must remain offline even when a vault contains an account binding.
for (const mode of ["property", "body"] as const) {
  for (const kind of ["TEXT", "CHECKLIST"] as const) {
    test('The Dida365 adapter maps all note prefixes identically for ' + kind + ' / ' + mode, async () => {
      const description = kind === "CHECKLIST" ? "desc" : "content";
      const results = [];
      const options = { notePrefix: "kc_", notePrefixHistory: ["todo-"] };
      for (const prefix of ["k-", "kotaracal-", "kotarcal-", "dida-", "kc_", "todo-"]) {
        const remote = {
          id: "item42", projectId: "project7", parentId: "parent12", kind, title: "Plan",
          [description]: "First description", status: 0, priority: 1, tags: ["sample"],
          isAllDay: true, timeZone: "Asia/Shanghai", repeatFlag: "RRULE:FREQ=WEEKLY",
          startDate: "2026-12-17T00:00:00+0800", dueDate: "2026-12-18T00:00:00+0800",
          ...(kind === "CHECKLIST" ? { items: [{ id: "item1", title: "A", status: 0 }] } : {}),
        };
        const writes: Record<string, unknown>[] = [];
        const api = new DidaApi("fixture", async ({ method, body, url }) => {
          if (method === "POST") {
            if (!url.endsWith("/task/item42") || !body) throw Error("Unexpected write");
            const changes = JSON.parse(body);
            writes.push(changes);
            Object.assign(remote, changes);
          } else if (method !== "GET" || !url.endsWith("/project/project7/task/item42")) {
            throw Error("Unexpected route");
          }
          return { status: 200, text: JSON.stringify(remote) };
        });
        const initial = (await api.get("project7", "item42"))!;
        let source = newNote(initial, mode, { notePrefix: prefix });
        if (mode === "property") source += "Personal journal";
        source = updateLinks(source, initial.id, { parent: "[[Local parent]]", children: [] }, options);
        source = source.replace("First description", "Meeting notes").replace("Plan", "Read together")
          .replace(prefix + "priority: 1", prefix + "priority: 5");
        const changed = readNote(source, initial, options);
        const saved = await api.update(changed);
        assert.equal(saved.parentId, initial.parentId);
        assert.deepEqual(saved.items, initial.items);
        assert.deepEqual(writes, [{
          id: initial.id, projectId: initial.projectId, title: "Read together",
          priority: 5, [description]: "Meeting notes",
        }]);
        assert.doesNotMatch(JSON.stringify(writes), /k-|kotaracal-|dida-|kc_|todo-|Local parent|Personal journal/);
        results.push(writes);

        Object.assign(remote, { title: "Next meeting", [description]: "New server text" });
        const incoming = (await api.get(initial.projectId, initial.id))!;
        const updated = updateNote(source, saved, incoming, options);
        assert.equal(linkedId(updated, options), initial.id);
        assert.ok(updated.includes(prefix + "title:"));
        assert.ok(updated.includes("[[Local parent]]"));
        assert.equal(readNote(updated, incoming, options).title, remote.title);
        const snapshot = descriptionSnapshot(updated, incoming, options);
        assert.equal(snapshot.content, "New server text");
        assert.equal(snapshot.mode, mode);
        assert.ok(snapshot.body.includes(mode === "property" ? "Personal journal" : "New server text"));
      }
      for (const writes of results) assert.deepEqual(writes, results[0]);
    });
  }
}
