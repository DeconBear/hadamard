export type ProjectInstructionMode = 'agents' | 'claude' | 'both';

export interface ProjectMemorySettings {
  compact: {
    enabled: boolean;
    autoCompactTokenLimit?: number;
    autoCompactTokenLimitScope: 'total' | 'body_after_prefix';
  };
}

export type ProjectMemorySettingsPatch = {
  compact?: Partial<ProjectMemorySettings['compact']>;
};
