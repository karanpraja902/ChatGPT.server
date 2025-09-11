"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getServerContextStatus = exports.validateServerContext = exports.manageServerContext = exports.getTokenLimit = exports.calculateMessageTokens = exports.estimateTokens = void 0;
// Token limits for different models (server-side with more conservative limits)
const MODEL_TOKEN_LIMITS = {
    'google': 140000, // Gemini 2.5 Flash - more conservative server limit
    'deepseek-r1': 140000, // DeepSeek R1
    'llama-3.1': 110000, // Llama 3.1
    'gpt-oss': 7000, // Conservative for smaller models
    'claude-3': 170000, // Claude 3 models
    'gpt-4': 110000, // GPT-4 models
    'gpt-3.5': 14000, // GPT-3.5 models
    'mistral': 28000, // Mistral models
    'llama-2': 3500, // Llama 2 models
};
// More accurate token estimation for server-side processing
const estimateTokens = (text) => {
    if (!text || typeof text !== 'string')
        return 0;
    // More sophisticated estimation considering:
    // - Average English word length
    // - Punctuation and special characters
    // - Code blocks and formatting
    const words = text.trim().split(/\s+/).length;
    const characters = text.length;
    // Base estimation from words (1.3 tokens per word on average)
    let tokens = Math.ceil(words * 1.3);
    // Adjust for character density (long words = more tokens)
    const avgWordLength = words > 0 ? characters / words : 0;
    if (avgWordLength > 6) {
        tokens *= 1.2; // Longer words typically mean more tokens
    }
    // Adjust for code blocks (more tokens per character)
    const codeBlocks = (text.match(/```[\s\S]*?```/g) || []).length;
    if (codeBlocks > 0) {
        tokens *= 1.4; // Code has higher token density
    }
    // Adjust for special characters and formatting
    const specialChars = (text.match(/[^\w\s]/g) || []).length;
    tokens += Math.ceil(specialChars * 0.1);
    return Math.max(tokens, 1);
};
exports.estimateTokens = estimateTokens;
// Calculate total tokens in messages array
const calculateMessageTokens = (messages) => {
    let totalTokens = 0;
    for (const message of messages) {
        // Handle different message formats
        if (message.parts && Array.isArray(message.parts)) {
            for (const part of message.parts) {
                if (part.type === 'text' && part.text) {
                    totalTokens += (0, exports.estimateTokens)(part.text);
                }
                else if (part.type === 'image') {
                    totalTokens += 150; // Conservative estimate for image processing
                }
                else if (part.type === 'file') {
                    totalTokens += 75; // File references
                }
            }
        }
        else if (message.content) {
            if (typeof message.content === 'string') {
                totalTokens += (0, exports.estimateTokens)(message.content);
            }
            else if (Array.isArray(message.content)) {
                for (const item of message.content) {
                    if (item.type === 'text' && item.text) {
                        totalTokens += (0, exports.estimateTokens)(item.text);
                    }
                }
            }
        }
        // Add overhead for message structure and metadata
        totalTokens += 15; // Role, timestamps, etc.
    }
    return totalTokens;
};
exports.calculateMessageTokens = calculateMessageTokens;
// Get token limit for a specific model
const getTokenLimit = (modelKey) => {
    // Extract base model name from full model string
    const baseModel = extractBaseModelName(modelKey);
    return MODEL_TOKEN_LIMITS[baseModel] || 7000; // Conservative default
};
exports.getTokenLimit = getTokenLimit;
// Extract base model name from various model string formats
const extractBaseModelName = (modelString) => {
    if (!modelString)
        return 'gpt-oss';
    const lower = modelString.toLowerCase();
    if (lower.includes('gemini') || lower.includes('google'))
        return 'google';
    if (lower.includes('deepseek'))
        return 'deepseek-r1';
    if (lower.includes('llama-3.1') || lower.includes('llama3.1'))
        return 'llama-3.1';
    if (lower.includes('llama-2') || lower.includes('llama2'))
        return 'llama-2';
    if (lower.includes('claude-3') || lower.includes('claude3'))
        return 'claude-3';
    if (lower.includes('gpt-4') || lower.includes('gpt4'))
        return 'gpt-4';
    if (lower.includes('gpt-3.5') || lower.includes('gpt3.5'))
        return 'gpt-3.5';
    if (lower.includes('mistral'))
        return 'mistral';
    return 'gpt-oss'; // Default for unknown models
};
// Server-side context window management
const manageServerContext = (messages, modelKey, systemPromptTokens = 800, memoryContextTokens = 500) => {
    const originalTokens = (0, exports.calculateMessageTokens)(messages);
    const tokenLimit = (0, exports.getTokenLimit)(modelKey);
    // Reserve tokens for system prompt, memory context, and response generation
    const reservedTokens = systemPromptTokens + memoryContextTokens + 2000;
    const availableTokens = Math.max(tokenLimit - reservedTokens, 1000);
    console.log(`🔍 Context Analysis: ${originalTokens} tokens, limit: ${tokenLimit}, available: ${availableTokens}`);
    // If within limits, return as-is
    if (originalTokens <= availableTokens) {
        return {
            messages,
            strategy: 'none',
            tokensReduced: 0,
            originalTokens,
            finalTokens: originalTokens,
            withinLimits: true
        };
    }
    // Apply smart truncation strategy
    const managedMessages = serverSmartTruncate(messages, availableTokens);
    const finalTokens = (0, exports.calculateMessageTokens)(managedMessages);
    console.log(`📊 Context managed: ${originalTokens} → ${finalTokens} tokens (${originalTokens - finalTokens} reduced)`);
    return {
        messages: managedMessages,
        strategy: 'smart_truncate',
        tokensReduced: originalTokens - finalTokens,
        originalTokens,
        finalTokens,
        withinLimits: finalTokens <= availableTokens
    };
};
exports.manageServerContext = manageServerContext;
// Smart truncation optimized for server-side processing
const serverSmartTruncate = (messages, availableTokens) => {
    if (messages.length <= 1)
        return messages;
    // Always preserve the last message (current user input)
    const lastMessage = messages[messages.length - 1];
    const lastMessageTokens = (0, exports.calculateMessageTokens)([lastMessage]);
    if (lastMessageTokens >= availableTokens) {
        console.warn(`⚠️ Single message exceeds limit: ${lastMessageTokens} tokens`);
        return [lastMessage];
    }
    // Calculate message priorities and select optimal subset
    const candidates = messages.slice(0, -1); // All except last
    const prioritizedCandidates = candidates.map((msg, index) => ({
        message: msg,
        tokens: (0, exports.calculateMessageTokens)([msg]),
        priority: calculateServerMessagePriority(msg, index, messages.length - 1),
        index
    }));
    // Sort by priority (highest first)
    prioritizedCandidates.sort((a, b) => b.priority - a.priority);
    // Greedily select messages that fit within token budget
    const selectedMessages = [];
    let usedTokens = lastMessageTokens;
    for (const candidate of prioritizedCandidates) {
        if (usedTokens + candidate.tokens <= availableTokens) {
            selectedMessages.push(candidate);
            usedTokens += candidate.tokens;
        }
    }
    // Sort selected messages back to original order
    selectedMessages.sort((a, b) => a.index - b.index);
    // Return selected messages plus the last message
    return [...selectedMessages.map(item => item.message), lastMessage];
};
// Calculate message priority for server-side processing
const calculateServerMessagePriority = (message, index, totalMessages) => {
    let priority = 0;
    // Recent messages have exponentially higher priority
    const recencyFactor = Math.pow(0.9, totalMessages - index - 1);
    priority += recencyFactor * 100;
    // System messages are critical
    if (message.role === 'system') {
        priority += 300;
    }
    // First message often contains important context
    if (index === 0) {
        priority += 200;
    }
    // Tool-related messages are important for context
    if (message.role === 'tool' || message.toolCalls || message.toolCallId) {
        priority += 150;
    }
    // Assistant messages that are responses to tools
    if (message.role === 'assistant' && index > 0) {
        const prevMessage = index > 0 ? message : null;
        if (prevMessage && (prevMessage.role === 'tool' || prevMessage.toolCalls)) {
            priority += 120;
        }
    }
    // Penalize very long messages (they consume too many tokens)
    const messageTokens = (0, exports.calculateMessageTokens)([message]);
    if (messageTokens > 1000) {
        priority *= 0.7; // Reduce priority for very long messages
    }
    else if (messageTokens < 50) {
        priority *= 1.2; // Boost priority for short messages
    }
    // Boost priority for messages with important keywords
    const content = extractMessageContent(message);
    const importantKeywords = ['error', 'important', 'remember', 'key', 'critical', 'warning'];
    const hasImportantKeywords = importantKeywords.some(keyword => content.toLowerCase().includes(keyword));
    if (hasImportantKeywords) {
        priority += 80;
    }
    return priority;
};
// Extract content from various message formats
const extractMessageContent = (message) => {
    if (typeof message.content === 'string') {
        return message.content;
    }
    else if (message.parts && Array.isArray(message.parts)) {
        return message.parts
            .filter((part) => part.type === 'text' && part.text)
            .map((part) => part.text)
            .join(' ');
    }
    else if (Array.isArray(message.content)) {
        return message.content
            .filter((item) => item.type === 'text' && item.text)
            .map((item) => item.text)
            .join(' ');
    }
    return '';
};
// Validate if context is within acceptable limits
const validateServerContext = (messages, modelKey, systemPromptTokens = 800, memoryContextTokens = 500) => {
    const tokens = (0, exports.calculateMessageTokens)(messages);
    const limit = (0, exports.getTokenLimit)(modelKey);
    const reservedTokens = systemPromptTokens + memoryContextTokens + 2000;
    const availableTokens = limit - reservedTokens;
    const valid = tokens <= availableTokens;
    const result = {
        valid,
        tokens,
        limit: availableTokens
    };
    if (!valid) {
        const excess = tokens - availableTokens;
        result.recommendation = `Context exceeds limit by ${excess} tokens. Consider using context management or switching to a model with higher token limit.`;
    }
    return result;
};
exports.validateServerContext = validateServerContext;
// Get context status for monitoring
const getServerContextStatus = (messages, modelKey, systemPromptTokens = 800, memoryContextTokens = 500) => {
    const currentTokens = (0, exports.calculateMessageTokens)(messages);
    const limit = (0, exports.getTokenLimit)(modelKey);
    const reservedTokens = systemPromptTokens + memoryContextTokens + 2000;
    const availableTokens = limit - reservedTokens;
    const percentage = Math.round((currentTokens / availableTokens) * 100);
    let status = 'ok';
    let message = 'Context usage is within acceptable limits';
    if (percentage >= 95) {
        status = 'danger';
        message = 'Context at critical level - immediate management required';
    }
    else if (percentage >= 80) {
        status = 'warning';
        message = 'Context usage high - consider management strategies';
    }
    return {
        status,
        percentage,
        currentTokens,
        limit: availableTokens,
        message
    };
};
exports.getServerContextStatus = getServerContextStatus;
exports.default = {
    manageServerContext: exports.manageServerContext,
    calculateMessageTokens: exports.calculateMessageTokens,
    getTokenLimit: exports.getTokenLimit,
    validateServerContext: exports.validateServerContext,
    getServerContextStatus: exports.getServerContextStatus,
    estimateTokens: exports.estimateTokens
};
