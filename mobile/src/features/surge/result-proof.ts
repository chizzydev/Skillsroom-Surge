import type { UploadedEvidence } from '../../api/uploads'
export function resultProofPayload(participantId: string, image: UploadedEvidence | null, score: string, link: string) {
  if (!image || image.evidence_type !== 'screenshot' || !image.mime_type.startsWith('image/'))
    throw new Error('Upload an image before submitting the result.')
  const optionalLink = link.trim()
  if (optionalLink && !/^https?:\/\//i.test(optionalLink))
    throw new Error('The optional link must start with https:// or http://.')
  return {
    claimed_winner_participant_id: participantId,
    ...(score.trim() ? { score_summary: score.trim() } : {}),
    evidence: [
      { evidence_type: 'screenshot' as const, uri: image.url, title: 'Result image proof' },
      ...(optionalLink ? [{ evidence_type: 'link' as const, uri: optionalLink, title: 'Additional result link' }] : []),
    ],
  }
}
