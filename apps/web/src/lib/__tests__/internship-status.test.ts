import { expect, it } from "vitest";
import { internshipAnswers } from "../profile-sync";
import { applyAgentSlotsToSandbox } from "../agent/sandbox-sync";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";

it.each([[null, undefined], [false, "无实习"], [true, "有相关实习"]] as const)(
  "round-trips internship status %s without answering for the applicant", (value, answer) => {
    const slots = internshipAnswers(value);
    expect(slots.internships).toBe(answer);
    expect(applyAgentSlotsToSandbox(DEFAULT_SANDBOX_STATE, slots).state.hasInternship).toBe(value);
  });
