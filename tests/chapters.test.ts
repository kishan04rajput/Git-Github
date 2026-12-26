import { describe, expect, it } from "vitest";
import { CHAPTERS } from "@/content/chapters";
import { startLesson, updateLesson } from "@/session/lesson-session";

describe.each(CHAPTERS)("chapter: $title", (chapter) => {
  it("can be finished with its own solutions, and no step is done before it starts", () => {
    let session = startLesson(chapter);
    chapter.steps.forEach((step, position) => {
      expect(session.stepIndex).toBe(position);
      expect(
        step.isComplete({ ...session.terminal, lastCommand: "", lastCommandSucceeded: true }),
        `step ${position + 1} is already complete`,
      ).toBe(false);

      const solution = step.getSolution(session.terminal.repository);
      solution.forEach((input, commandPosition) => {
        session = updateLesson(chapter, session, { type: "submit", input });
        const isLastCommand = commandPosition === solution.length - 1;
        expect(session.isStepComplete, `step ${position + 1} after ${input}`).toBe(isLastCommand);
      });
      session = updateLesson(chapter, session, { type: "continue" });
    });
    expect(session.isFinished).toBe(true);
    expect(updateLesson(chapter, session, { type: "restart" }).stepIndex).toBe(0);
  });

  it("cannot skip a step", () => {
    const session = startLesson(chapter);
    expect(updateLesson(chapter, session, { type: "continue" })).toBe(session);
  });

  it("only uses balanced backticks", () => {
    for (const { story, task, outcome } of chapter.steps) {
      for (const text of [story, task, outcome]) {
        expect(text.split("`").length % 2, text).toBe(1);
      }
    }
  });
});

it("gives every chapter its own address", () => {
  expect(new Set(CHAPTERS.map(({ slug }) => slug)).size).toBe(CHAPTERS.length);
});
