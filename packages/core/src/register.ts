import type { DataOf, DefaultModels } from "./data/resource-records";

export interface CmssyRegister {}

type RegisteredModels = CmssyRegister extends { models: infer Models }
  ? Models
  : DefaultModels;

export type RegisteredModel = keyof RegisteredModels & string;

export type RegisteredData<Slug extends RegisteredModel> = DataOf<RegisteredModels[Slug]>;
