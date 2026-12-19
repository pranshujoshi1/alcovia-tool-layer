import { validateCaller } from '../core/access.js';
import { searchFaqsArgsSchema, validateToolRequest } from '../core/validation.js';
import { Faq } from '../db/models.js';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been',
  'i', 'me', 'my', 'we', 'our', 'you', 'your', 'they', 'their',
  'do', 'does', 'did', 'can', 'could', 'will', 'would', 'should',
  'what', 'when', 'where', 'which', 'who', 'whom', 'how', 'why',
  'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as',
  'and', 'or', 'if', 'it', 'this', 'that', 'there', 'any', 'about',
]);

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text) {
  const words = normalizeText(text).split(' ').filter(Boolean);
  const meaningful = words.filter((w) => !STOP_WORDS.has(w));
  return meaningful.length > 0 ? meaningful : words;
}

function scoreFaq(faq, normalizedQuery, queryTokens) {
  const qNorm = normalizeText(faq.question);
  const aNorm = normalizeText(faq.answer);
  const cNorm = normalizeText(faq.category);

  const qTokens = new Set(tokenize(faq.question));
  const aTokens = new Set(tokenize(faq.answer));
  const cTokens = new Set(tokenize(faq.category));

  let score = 0;
  let matchedTokens = 0;

  if (qNorm.includes(normalizedQuery)) {
    score += 25;
  } else if (aNorm.includes(normalizedQuery)) {
    score += 12;
  }

  for (const token of queryTokens) {
    let tokenMatched = false;
    if (qTokens.has(token) || qNorm.includes(token)) {
      score += 4;
      tokenMatched = true;
    }
    if (aTokens.has(token) || aNorm.includes(token)) {
      score += 2;
      tokenMatched = true;
    }
    if (cTokens.has(token) || cNorm.includes(token)) {
      score += 1;
      tokenMatched = true;
    }
    if (tokenMatched) {
      matchedTokens += 1;
    }
  }

  if (matchedTokens === 0) {
    return 0;
  }

  // Require stronger coverage on multi-word queries to avoid irrelevant hits
  if (queryTokens.length >= 3 && matchedTokens === 1 && score < 5) {
    return 0;
  }

  return score + matchedTokens * 2;
}

export async function searchFaqs(rawBody) {
  const { caller_id, role, args } = validateToolRequest(rawBody, searchFaqsArgsSchema);
  const caller = await validateCaller(caller_id, role);

  const allowedAudiences = caller.role === 'coach' ? ['all', 'internal'] : ['all'];
  const faqs = await Faq.find({ audience: { $in: allowedAudiences } }).lean();

  const normalizedQuery = normalizeText(args.query);
  const queryTokens = tokenize(args.query);

  if (!normalizedQuery || queryTokens.length === 0) {
    return { results: [] };
  }

  const ranked = faqs
    .map((faq) => ({
      faq,
      score: scoreFaq(faq, normalizedQuery, queryTokens),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      if (b.faq.updated_at !== a.faq.updated_at) {
        return b.faq.updated_at.localeCompare(a.faq.updated_at);
      }
      return a.faq.faq_id.localeCompare(b.faq.faq_id);
    });

  return {
    results: ranked.map(({ faq }) => ({
      faq_id: faq.faq_id,
      question: faq.question,
      answer: faq.answer,
      updated_at: faq.updated_at,
    })),
  };
}
