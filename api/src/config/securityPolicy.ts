export const securityPolicy = {
  auth: {
    loginWindowMinutes: 15,
    maxFailuresPerIdentity: 5,
    maxFailuresPerIp: 12,
    blockMinutes: 15
  },
  playerActions: {
    matchCreateWindowMinutes: 10,
    maxMatchCreatesPerUser: 8,
    evidenceUploadWindowMinutes: 10,
    maxEvidenceUploadsPerUser: 20
  },
  adminActions: {
    mutationWindowMinutes: 5,
    maxMutationsPerAdmin: 60,
    sensitiveStepUpWindowMinutes: 60
  }
} as const;
