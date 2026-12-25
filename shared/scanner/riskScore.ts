import type { Finding, RiskBand, SecretCategory } from '../types';

const CATEGORY_WEIGHTS: Record<SecretCategory, { first: number; repeat: number }> = {
  PRIVATE_KEY: { first: 55, repeat: 15 },
  AWS_KEY: { first: 36, repeat: 10 },
  API_KEY: { first: 35, repeat: 10 },
  GITHUB_TOKEN: { first: 35, repeat: 10 },
  GOOGLE_KEY: { first: 34, repeat: 10 },
  JWT: { first: 32, repeat: 9 },
  AADHAAR: { first: 30, repeat: 10 },
  PAN: { first: 28, repeat: 9 },
  HIGH_ENTROPY_SECRET: { first: 26, repeat: 8 },
  UPI_ID: { first: 14, repeat: 4 },
  EMAIL: { first: 12, repeat: 3 },
  IPV4: { first: 10, repeat: 3 },
};

export function computeRiskScore(findings: Finding[]): {
  riskScore: number;
  riskBand: RiskBand;
} {
  if (findings.length === 0) {
    return { riskScore: 0, riskBand: 'LOW' };
  }

  const seenByCategory = new Map<SecretCategory, number>();
  let total = 0;

  for (const finding of findings) {
    const seen = seenByCategory.get(finding.category) ?? 0;
    const weights = CATEGORY_WEIGHTS[finding.category];
    total += seen === 0 ? weights.first : weights.repeat;
    seenByCategory.set(finding.category, seen + 1);
  }

  const riskScore = Math.min(100, Math.round(total));
  return {
    riskScore,
    riskBand: getRiskBand(riskScore),
  };
}

export function getRiskBand(score: number): RiskBand {
  if (score >= 75) return 'CRITICAL';
  if (score >= 50) return 'HIGH';
  if (score >= 25) return 'MODERATE';
  return 'LOW';
}
