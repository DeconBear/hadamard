import type { HadamardSkillDefinition } from '../../types.js';
import {
  cloneHadamardSkillDefinition,
  loadHadamardSkillDefinitions,
} from './hadamardSkills.js';

export interface SkillCompositionParts {
  additionalSkillDirectories: string[];
  directSkills: HadamardSkillDefinition[];
  explicitSkills: HadamardSkillDefinition[];
  managedSkills: HadamardSkillDefinition[];
  disableDefaultSkills: boolean;
  loadDefaultSkillDirectories?: boolean;
}

export async function refreshDynamicSkillRegistry(input: {
  registry: Map<string, HadamardSkillDefinition>;
  composition: SkillCompositionParts;
  homeDir: string;
  workDir: string;
}): Promise<number> {
  const { composition } = input;
  const refreshed = await loadHadamardSkillDefinitions({
    homeDir: input.homeDir,
    workDir: input.workDir,
    skillDirectories: composition.additionalSkillDirectories,
    disableDefaultSkills: composition.disableDefaultSkills,
    loadDefaultSkillDirectories: composition.loadDefaultSkillDirectories,
  });
  const ordered = [
    ...refreshed,
    ...composition.directSkills,
    ...composition.managedSkills,
    ...composition.explicitSkills,
  ];
  const next = new Map<string, HadamardSkillDefinition>();
  for (const definition of ordered) {
    next.set(definition.name, cloneHadamardSkillDefinition(definition));
  }
  let changes = 0;
  for (const [name, definition] of next) {
    const previous = input.registry.get(name);
    if (!previous || previous.description !== definition.description
      || previous.version !== definition.version) changes += 1;
  }
  for (const name of input.registry.keys()) {
    if (!next.has(name)) changes += 1;
  }
  input.registry.clear();
  for (const [name, definition] of next) input.registry.set(name, definition);
  return changes;
}
