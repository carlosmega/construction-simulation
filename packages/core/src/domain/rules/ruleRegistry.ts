import type { SectorRuleProvider } from './ruleTypes.js';
import { RoadSectorRuleProvider } from './roadRules.js';

/**
 * Registry mapping ProjectType codes to their vertical rule providers.
 * Adding a new sector (e.g., 'telecom_tower', 'mining_pit') only requires registering a provider here.
 */
export class SectorRuleRegistry {
  private readonly providers = new Map<string, SectorRuleProvider>();

  constructor(initialProviders: SectorRuleProvider[] = [new RoadSectorRuleProvider()]) {
    for (const provider of initialProviders) {
      this.register(provider);
    }
  }

  public register(provider: SectorRuleProvider): void {
    this.providers.set(provider.projectTypeCode, provider);
  }

  public get(projectTypeCode: string): SectorRuleProvider {
    const provider = this.providers.get(projectTypeCode);
    if (!provider) {
      throw new Error(`No SectorRuleProvider registered for project type "${projectTypeCode}"`);
    }
    return provider;
  }

  public listSupportedTypes(): string[] {
    return Array.from(this.providers.keys());
  }
}
