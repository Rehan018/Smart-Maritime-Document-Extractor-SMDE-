export interface PromptContext {
  fileName: string;
  mimeType: string;
}

export interface PromptBuildOptions {
  extraInstructions?: string[];
}
