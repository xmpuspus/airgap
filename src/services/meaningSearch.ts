/**
 * Finds records by meaning with a small on-device model. It turns the question
 * and each record into a list of numbers, and compares those lists. It writes
 * no text: the app shows the approved record.
 */

import {initLlama, type LlamaContext} from 'llama.rn';
import {config} from '../config/loader';
import {getAllDocuments} from '../knowledge';
import type {KBDocument} from '../types/knowledge';
import {fnv1a32} from '../utils/hash';
import {logger} from './logger';
import {searchModelManager} from './modelManager';
import {comparesValues, rankByMeaning, searchKB} from './searchService';
import {getSecureStore} from './secureStorage';

const STORE_KEY = 'search_vectors';
// Below this many characters, a failure is not about length.
const SHORTEST_PART = 500;

interface SavedVectors {
  model: string;
  vectors: Record<string, number[]>;
}

function toUnitLength(vector: number[]): number[] {
  const length = Math.hypot(...vector) || 1;
  // Four decimals keep the saved file small and do not change the order.
  return vector.map(value => Math.round((value / length) * 10000) / 10000);
}

function readSaved(model: string): Record<string, number[]> {
  try {
    const saved = JSON.parse(
      getSecureStore('model-manager').getString(STORE_KEY) ?? 'null',
    ) as SavedVectors | null;
    return saved?.model === model ? saved.vectors : {};
  } catch {
    return {};
  }
}

class MeaningSearch {
  private context: LlamaContext | null = null;
  private vectors = new Map<string, number[]>();
  // The records that the vectors belong to. A sync replaces the array.
  private records: KBDocument[] | null = null;
  private preparing: Promise<boolean> | null = null;
  // A release during a load must win, so each load checks this count.
  private releases = 0;

  /** True when every current record has its numbers. */
  isReady(): boolean {
    return this.context !== null && this.records === getAllDocuments();
  }

  /** Loads the model if it is on the device, then computes the records that are new. */
  prepare(): Promise<boolean> {
    if (this.preparing) return this.preparing;
    const run = this.run().finally(() => {
      if (this.preparing === run) this.preparing = null;
    });
    this.preparing = run;
    return run;
  }

  private async run(): Promise<boolean> {
    const started = this.releases;
    const model = config.knowledge.search?.model;
    if (!model || !searchModelManager || config.llm?.mode === 'demo') return false;
    if (this.isReady()) return true;
    try {
      if (!this.context) {
        if (!(await searchModelManager.isModelDownloaded())) return false;
        const context = await initLlama({
          model: searchModelManager.getModelPath(),
          embedding: true,
          n_ctx: model.contextSize ?? 2048,
          // The encoder reads one whole record in one batch.
          n_batch: model.contextSize ?? 2048,
          n_ubatch: model.contextSize ?? 2048,
          n_threads: model.threads ?? 4,
          use_mlock: false,
        });
        if (this.releases !== started) {
          await context.release();
          return false;
        }
        this.context = context;
      }
      const records = getAllDocuments();
      const saved = readSaved(model.sha256);
      const current: Record<string, number[]> = {};
      const vectors = new Map<string, number[]>();
      for (const record of records) {
        const text = model.recordPrompt
          .replace('{title}', () => record.title)
          .replace('{text}', () => record.content);
        const key = `${fnv1a32(text)}:${text.length}`;
        const vector =
          saved[key] ??
          (await this.embed(text).catch(err => {
            if (text.length < SHORTEST_PART) throw err;
            return null;
          }));
        if (vector) current[key] = vector;
        // A part is not saved, because the fault can be gone at the next start.
        vectors.set(record.id, vector ?? (await this.embedPart(text)));
      }
      if (this.releases !== started) return false;
      getSecureStore('model-manager').set(
        STORE_KEY,
        JSON.stringify({model: model.sha256, vectors: current}),
      );
      this.vectors = vectors;
      this.records = records;
      return this.isReady();
    } catch (err) {
      logger.warn('meaningSearch', 'Search by meaning is off, search by words continues', {
        err: String(err),
      });
      return false;
    }
  }

  private async embed(text: string): Promise<number[]> {
    if (!this.context) throw new Error('search model not loaded');
    const {embedding} = await this.context.embedding(text);
    return toUnitLength(embedding);
  }

  // The model refuses a text that is longer than its context. The first part of
  // a long record still says what it is about, so one record cannot stop the rest.
  private async embedPart(text: string): Promise<number[]> {
    const part = text.slice(0, Math.ceil(text.length / 2));
    try {
      return await this.embed(part);
    } catch (err) {
      if (!this.context || part.length < SHORTEST_PART) throw err;
      return this.embedPart(part);
    }
  }

  /** How close each record is to the question, from -1 to 1. Null when it cannot tell. */
  async scores(question: string): Promise<Map<string, number> | null> {
    if (!this.isReady()) {
      // A sync can replace the records while the app runs.
      if (this.context) this.prepare();
      return null;
    }
    const model = config.knowledge.search?.model;
    if (!model) return null;
    try {
      const wanted = await this.embed(model.queryPrompt.replace('{text}', () => question));
      // The person can delete the model in the meantime.
      if (!this.isReady()) return null;
      const vectors = [...this.vectors];
      if (wanted.some(Number.isNaN) || vectors.some(([, v]) => v.length !== wanted.length)) {
        throw new Error('the model returned numbers that do not fit the records');
      }
      return new Map(
        vectors.map(([id, vector]) => [
          id,
          vector.reduce((sum, value, i) => sum + value * wanted[i], 0),
        ]),
      );
    } catch (err) {
      logger.warn('meaningSearch', 'Question skipped', {err: String(err)});
      return null;
    }
  }

  async release(): Promise<void> {
    const context = this.context;
    this.releases += 1;
    this.preparing = null;
    this.context = null;
    this.records = null;
    this.vectors = new Map();
    await context?.release();
  }
}

export const meaningSearch = new MeaningSearch();

/** The records for a question. Without a ready model, search by words finds them. */
export async function findRecords(query: string, options?: {topK?: number}): Promise<KBDocument[]> {
  const records = getAllDocuments();
  const scores = comparesValues(query) ? null : await meaningSearch.scores(query);
  // The scores belong to the old records if a sync came in between.
  const fits = scores !== null && records === getAllDocuments();
  return fits ? rankByMeaning(query, scores, options) : searchKB(query, options);
}
