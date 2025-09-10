import { Request, Response } from 'express';
import { streamText, experimental_generateImage as generateImage, convertToModelMessages, smoothStream, generateText } from 'ai';
import { createVertex } from '@ai-sdk/google-vertex';
// import { googleTools } from '@ai-sdk/google/internal';
import asyncHandler from 'express-async-handler'
import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import { GoogleGenerativeAIProviderOptions } from '@ai-sdk/google';
import { v2 as cloudinary } from 'cloudinary';
import MemoryClient from 'mem0ai';
import { google } from '@ai-sdk/google';


// import { GoogleAICacheManager } from '@google/generative-ai/server';


// Model provider imports
import { 
  streamTextWithFallback, 
  generateTextWithFallback, 
  getAvailableModels, 
  isValidModel, 
  DEFAULT_MODEL,
  AVAILABLE_MODELS 
} from '../../services/modelProvider';

// Context management imports
import { 
  manageContext, 
  calculateMessageTokens, 
  validateContext,
  getTokenLimit 
} from '../../services/contextManager';


const cloudinaryConfig = {
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
};

// Validate Cloudinary configuration
if (!cloudinaryConfig.cloud_name || !cloudinaryConfig.api_key || !cloudinaryConfig.api_secret) {
  console.warn(' Cloudinary configuration incomplete. Image uploads may fail.');
  console.log('Cloudinary config:', {
    cloud_name: cloudinaryConfig.cloud_name ? 'SET' : 'MISSING',
    api_key: cloudinaryConfig.api_key ? 'SET' : 'MISSING',
    api_secret: cloudinaryConfig.api_secret ? 'SET' : 'MISSING'
  });
}

cloudinary.config(cloudinaryConfig);

// Initialize MemoryClient and suppress telemetry errors
let mem0: any = null;
try {
  // Override console.error to suppress telemetry errors
  const originalConsoleError = console.error;
  console.error = (...args) => {
    const message = args.join(' ');
    if (message.includes('Telemetry event capture failed') || 
        message.includes('fetch failed') || 
        message.includes('UND_ERR_CONNECT_TIMEOUT')) {
      // Suppress telemetry-related errors
      return;
    }
    originalConsoleError.apply(console, args);
  };

  mem0 = new MemoryClient({ 
    apiKey: process.env.MEM0_API_KEY!
  });
  console.log("✅ Mem0 initialized:", !!process.env.MEM0_API_KEY);
} catch (error) {
  console.warn("⚠️ Mem0 initialization failed:", error);
  mem0 = null;
}

export const streamChat = asyncHandler(async (req: Request, res: Response): Promise<void> => {

  try {
  console.log("streamChat req.body:")
    const { messages, userId, model: requestedModel } = req.body;

    
    if (!messages || !Array.isArray(messages)) {
      res.status(400).json({ 
        success: false,
        error: 'Messages array is required' 
      });
      return;
    }

    let transformedMessages: any[] = await Promise.all(
      messages.map(async (msg) => {
        // Handle tool messages properly
        if (msg.role === 'tool') {
          return {
            role: msg.role,
            content: msg.content,
            toolCallId: msg.toolCallId,
            toolName: msg.toolName
          };
        }

        // Fast path for simple text messages (most common case)
        if (!msg.parts || !Array.isArray(msg.parts)) {
          return msg.content?.trim() ? {
            role: msg.role,
            content: msg.content
          } : null;
        }

        // Process multimodal content efficiently without blocking
        const content: any[] = [];
        
        for (const part of msg.parts) {
          if (part.type === 'text' && part.text?.trim()) {
            content.push({ type: 'text', text: part.text });
          } else if (part.type === 'file' && part.url && part.mediaType?.startsWith('image/')) {
            content.push({ type: 'image', image: new URL(part.url) });
          } else if (part.type === 'file' && part.url && part.mediaType === 'application/pdf') {
            // For PDFs, provide immediate text description instead of blocking download
            let pdfContent = `PDF Document: ${part.filename || 'Document'}\nURL: ${part.url}`;
            
            if (part.pdfAnalysis) {
              pdfContent += `\n\nPDF Analysis:\n- Page Count: ${part.pdfAnalysis.pageCount || 'Unknown'}`;
              if (part.pdfAnalysis.text) {
                pdfContent += `\n- Extracted Text: ${part.pdfAnalysis.text.substring(0, 1500)}${part.pdfAnalysis.text.length > 1500 ? '...' : ''}`;
              }
            }
            
            content.push({ type: 'text', text: pdfContent });
          }
        }
        
        // Fallback to simple content if no parts processed
        if (content.length === 0 && msg.content?.trim()) {
          return {
            role: msg.role,
            content: msg.content
          };
        }
        
        return content.length > 0 ? {
          role: msg.role,
          content
        } : null;
      })
    );
    
    // Filter out null values
    transformedMessages = transformedMessages.filter(msg => msg !== null && msg !== undefined);
    
    // Check if messages contain file parts
    const fileAnalysis = {
      hasFiles: false,
      fileCount: 0,
      fileTypes: [] as string[],
      files: [] as any[]
    };
    
    transformedMessages.forEach(msg => {
      if (msg.content && Array.isArray(msg.content)) {
        msg.content.forEach((part: any) => {
          // Check for file type in different possible structures
          if (part.type === 'file' || part.type === 'image' || part.url || part.mediaType) {
            fileAnalysis.hasFiles = true;
            fileAnalysis.fileCount++;
            fileAnalysis.fileTypes.push(part.mediaType || part.type || 'unknown');
            fileAnalysis.files.push({
              url: part.url,
              filename: part.filename,
              mediaType: part.mediaType || part.type,
              role: msg.role,
              type: part.type
            });
          }
        });
      }
    });
    
    // Retrieve relevant memories for context with timeout
    let longTermMemory: any[] = [];
    try {
      if (userId !== 'guest' && !fileAnalysis.hasFiles && mem0) {
        // Get the latest user message for query context
        const latestUserMessage = transformedMessages
          .filter(msg => msg.role === 'user')
          .slice(-1)[0];
        
        const query = latestUserMessage?.content || latestUserMessage?.parts?.[0]?.text || "User uploaded file(s)";
        
        // Add timeout to prevent long waits
        const memoryPromise = mem0.getAll({
          user_id: userId,
          page: 1,
          page_size: 5  // Reduced from 10 to 5
        });
        
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Memory retrieval timeout')), 10000) // 2 second timeout
        );
        
        const memories: any = await Promise.race([memoryPromise, timeoutPromise]);
        longTermMemory = (memories.results || [])?.map((mem: any) => ({
          role: mem.user_id === userId ? 'user' : 'model',
          parts: [{ text: mem.memory }]
        }));
      }
    } catch (memErr) {
      console.warn('⚠️ Memory retrieval failed:', (memErr as Error).message);
    }
    
  
 
    // console.log("convertedMessages:", convertedMessages.length);
    
    // Determine` which model to use
    console.log("requestedModel:", requestedModel)
    const modelKey = requestedModel && isValidModel(requestedModel) ? requestedModel : DEFAULT_MODEL;
    console.log(`Using model: ${modelKey} (${AVAILABLE_MODELS[modelKey]?.displayName})`);
    console.log("modelKey:", modelKey)
    
    // Manage context length to prevent token limit errors
    const managedMessages = await manageContext(transformedMessages, modelKey);
    
    
    // Validate final context
    const validation = validateContext(managedMessages, modelKey);
    if (!validation.valid) {
      console.error(` Context validation failed: ${validation.suggestion}`);
      res.status(400).json({
        success: false,
        error: `Context too large for model ${modelKey}. ${validation.suggestion}`,
        details: {
          tokens: validation.tokens,
          limit: validation.limit,
          modelKey
        }
      });
      return;
    }
    
    // Build tools - only for Google models for now
    const tools = modelKey === 'google' ? {
      code_execution: google.tools.codeExecution({}),
      google_search: google.tools.googleSearch({}),
      url_context: google.tools.urlContext({}),
    } : undefined;
    
    // Build provider options - only for Google models
    const providerOptions = modelKey === 'google' ? {
      google: {
        thinkingConfig: {
          includeThoughts: true,
        },
        
      } satisfies GoogleGenerativeAIProviderOptions,
    } : undefined;
    // console.log("managedMessages:", managedMessages)
    
    // Add memory context to messages if available
    let finalMessages = transformedMessages;
    if (longTermMemory && longTermMemory.length > 0) {
      finalMessages = [
        {
          role: 'system',
          content: `Here are some relevant memories from previous conversations that might help provide better context:\n\n${longTermMemory.map(mem => `${mem.role}: ${mem.parts[0].text}`).join('\n')}\n\nPlease use this information to provide more personalized and contextually relevant responses.`
        },
        ...transformedMessages
      ];
    }

    // Use finalMessages directly for better performance
    const optimizedMessages = finalMessages;
    
    // Wrap the model call in try-catch to catch OpenRouter errors before streaming
    let result;
    try {
      result = await streamText({
        model: google('gemini-2.5-flash'),
        tools,
        providerOptions,
        messages: optimizedMessages,
        temperature: 0.4,
      });
    } catch (modelError: any) {
      console.error(' Model call failed:', modelError);
      
      // Enhanced error handling for different error types
      let errorMessage = 'Internal server error';
      let errorDetails = '';
      let statusCode = 500;
      
      // Handle OpenRouter rate limit errors
      if (modelError.message && modelError.message.includes('Rate limit exceeded')) {
        
        errorMessage = 'Rate limit exceeded for this model. Please try again later or add credits to your OpenRouter account.';
        errorDetails = modelError.message;
        statusCode = 429;
        console.log("modelError:", modelError)
      }
      // Handle API key errors
      else if (modelError.message && modelError.message.includes('API key')) {
        errorMessage = 'API key error. Please check your model configuration.';
        errorDetails = modelError.message;
        statusCode = 401;
        console.log("modelError:", modelError)
      }
      // Handle model not found errors
      else if (modelError.message && modelError.message.includes('not found')) {
        errorMessage = 'Model not available. Please try a different model.';
        errorDetails = modelError.message;
        statusCode = 404;
        console.log("modelError:", modelError)
      }
      // Handle other specific errors
      else if (modelError.message) {
        errorMessage = modelError.message;
        if (modelError.code) {
          errorDetails = `Error code: ${modelError.code}`;
        }
        if (modelError.status) {
          errorDetails = `${errorDetails} | Status: ${modelError.status}`;
        }
        console.log("modelError:", modelError)
      }
      
      console.log("errorMessage:", errorMessage)
      // Extract additional error information from AI SDK errors
      if (modelError.data && modelError.data.error) {
        const aiError = modelError.data.error;
        if (aiError.message) {
          errorMessage = aiError.message;
        }
        if (aiError.code) {
          errorDetails = `${errorDetails} | AI Error Code: ${aiError.code}`;
        }
        console.log("modelError:", modelError)
      }
      
      // Send error response immediately
      if (!res.headersSent) {
        res.status(statusCode).json({ 
          success: false,
          error: errorMessage,
          details: errorDetails || undefined,
          timestamp: new Date().toISOString(),
          errorType: 'model_error'
        });
        return; // Exit early
      }
    }
    
    // Check if result is defined before proceeding
    if (!result) {
      console.error(' No result from model call');
      if (!res.headersSent) {
        res.status(500).json({ 
          success: false,
          error: 'Model call failed to return a result',
          timestamp: new Date().toISOString()
        });
      }
      return;
    }
    
    // Stream response directly to client with error handling
    try {
      result.pipeTextStreamToResponse(res,{
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
        }
      });
      
      // Store conversation in memory asynchronously (non-blocking)
      if (process.env.MEM0_API_KEY && userId && mem0) {
        setImmediate(async () => {
          try {
            // Only store the last few messages to reduce payload size
            const recentMessages = transformedMessages.slice(-3); // Only last 3 messages
            const formattedMessages = recentMessages.map(msg => ({
              role: msg.role,
              content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content)
            }));
            
            // Add timeout for memory storage
            const storagePromise = mem0.add(formattedMessages, {
              user_id: userId
            });
            
            const timeoutPromise = new Promise((_, reject) => 
              setTimeout(() => reject(new Error('Memory storage timeout')), 2000)
            );
            
            await Promise.race([storagePromise, timeoutPromise]);
            console.log(`📝 Stored conversation in memory for user ${userId}`);
          } catch (memoryError) {
            console.warn('⚠️ Memory storage failed:', memoryError);
          }
        });
      }
    } catch (streamError) {
      console.error(' Error streaming response:', streamError);
      
      // Fallback: send a simple text response
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.write('I apologize, but I encountered an error while processing your request. Please try again.');
        res.end();
      }
    }


  } catch (error: any) {
    console.error('Streaming error:', error);
    if (!res.headersSent) {
      // Provide detailed error information
      let errorMessage = 'Internal server error';
      let errorDetails = '';
      
      if (error.message) {
        errorMessage = error.message;
      }
      
      if (error.code) {
        errorDetails = `Error code: ${error.code}`;
      }
      
      if (error.status) {
        errorDetails = `${errorDetails} | Status: ${error.status}`;
      }
      
      res.status(500).json({ 
        success: false,
        error: errorMessage,
        details: errorDetails || undefined,
        timestamp: new Date().toISOString()
      });
    }
  }
});

// Image Generation Endpoint


export const generateImageHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  try {
    const { prompt, aspectRatio = '16:9', size = '1024x1024' } = req.body;
    
    if (!prompt) {
      res.status(400).json({ 
        success: false,
        error: 'Prompt is required for image generation' 
      });
      return;
    }

    console.log(`Generating image with prompt: ${prompt}`);

    // Read the clever-bee service account credentials
    // const serviceAccountPath = path.join(__dirname, '../../clever-bee-468418-s7-9d2a25e023ff.json');
    // const serviceAccountKey = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'));

    // const vertex = createVertex({
    //   project: serviceAccountKey.project_id,
    //   location: 'us-central1',
    //   googleAuthOptions: {
    //     credentials: serviceAccountKey,
    //   },
    // });

    // const { image } = await generateImage({
    //   model: vertex.image('imagen-3.0-generate-002'),
    //   prompt: prompt,
    //   aspectRatio: '16:9',
    // });
    const result = await generateText({
      model: google('gemini-2.0-flash-exp'),
      providerOptions: {
        google: { responseModalities: ['TEXT', 'IMAGE'] },
      },
      prompt: prompt,
    });
    console.log("resultfiles:", result.files);
//     const imageBase64 = result.files[0].base64;
//     for (const file of result.files) {
//       if (file.mediaType.startsWith('image/')) {
// console.log("Imagefile:", file)
//         // The file object provides multiple data formats:
//         // Access images as base64 string, Uint8Array binary data, or check type
//         // - file.base64: string (data URL format)
//         // - file.uint8Array: Uint8Array (binary data)
//         // - file.mediaType: string (e.g. "image/png")
//       }
//     }
    
//     console.log(
//       `Revised prompt: ${providerMetadata.vertex.images[0].revisedPrompt}`,
//     );

//     console.log(' Image generated successfully');
//     console.log('Image type:', typeof image);
//     console.log('Image object keys:', Object.keys(image));
//     console.log('Image object:', JSON.stringify(image, null, 2));
    
    // Convert image to base64 string
    const image = result.files[0];
    let imageBase64;
    if (typeof image === 'string') {
      imageBase64 = image;
    } else if (image && typeof image === 'object') {
      // Handle different image object formats
      if ('base64' in image && image.base64) {
        imageBase64 = image.base64;
      } else if ('toString' in image && typeof image.toString === 'function') {
        imageBase64 = image.toString();
      } else {
        // Try to convert to base64 using Buffer
        imageBase64 = Buffer.from(image as any).toString('base64');
      }
    } else {
      throw new Error('Invalid image format received from Vertex AI');
    }
    
    console.log('Image base64 length:', imageBase64.length);
    
    let cloudinaryUrl: string;
    try {
      cloudinaryUrl = await uploadBase64ImageToCloudinary(imageBase64, prompt);
    } catch (uploadError) {
      console.error('Failed to upload to Cloudinary, falling back to base64:', uploadError);
      // Fallback to base64 if Cloudinary upload fails
      cloudinaryUrl = `data:image/png;base64,${imageBase64}`;
    }

    // Generate AI commentary about the image
    const commentaryResult = await streamText({
      model: google('gemini-2.5-flash'),
      messages: [
        {
          role: 'user',
          content: `I just generated an image with the prompt: "${prompt}". Please provide a brief, friendly commentary about this image generation. Keep it under 2-3 sentences and make it conversational. Don't describe the image itself, just comment on the generation process or creative aspect.`
        }
      ],
      temperature: 0.7,
    });

    // Get the commentary text
    let commentary = '';
    for await (const chunk of commentaryResult.textStream) {
      commentary += chunk;
    }

    const response = {
      success: true,
      data: {
        image: cloudinaryUrl,
        prompt: prompt,
        aspectRatio: aspectRatio,
        size: size,
        generatedAt: new Date().toISOString(),
        commentary: commentary.trim()
      }
    };
    console.log("responseImage:", response.data.image);
    console.log("responseImage type:", typeof response.data.image);
    console.log("Full response data:", JSON.stringify(response.data, null, 2));
    res.status(200).json(response);

  } catch (error: any) {
    console.error('Image generation error:', error);
    
    // Provide detailed error information
    let errorMessage = 'Failed to generate image';
    let errorDetails = '';
    
    if (error.message) {
      errorMessage = error.message;
    }
    
    if (error.code) {
      errorDetails = `Error code: ${error.code}`;
    }
    
    if (error.status) {
      errorDetails = `${errorDetails} | Status: ${error.status}`;
    }
    
    res.status(500).json({ 
      success: false,
      error: errorMessage,
      details: errorDetails || undefined,
      timestamp: new Date().toISOString()
    });
  }
});



// Get available models endpoint
export const getAvailableModelsHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  try {
    const models = getAvailableModels();
    
    res.status(200).json({
      success: true,
      data: {
        models,
        defaultModel: DEFAULT_MODEL
      }
    });
  } catch (error: any) {
    console.error('Get models error:', error);
    res.status(500).json({ 
      success: false,
      error: error.message || 'Failed to get available models',
      timestamp: new Date().toISOString()
    });
  }
});

// Helper function to upload base64 image to Cloudinary
const uploadBase64ImageToCloudinary = async (base64Data: string, prompt: string): Promise<string> => {
  try {
    // Create a unique filename based on prompt and timestamp
    const timestamp = Date.now();
    const sanitizedPrompt = prompt.replace(/[^a-zA-Z0-9]/g, '_').substring(0, 50);
    const filename = `ai-generated-${sanitizedPrompt}-${timestamp}`;
    
    console.log('Uploading to Cloudinary - Base64 length:', base64Data.length);
    console.log('Base64 starts with:', base64Data.substring(0, 50));
    
    // Ensure base64 data has proper format for Cloudinary
    let formattedBase64 = base64Data;
    if (!base64Data.startsWith('data:image/')) {
      formattedBase64 = `data:image/png;base64,${base64Data}`;
    }
    
    // Upload to Cloudinary
    const result = await cloudinary.uploader.upload(formattedBase64, {
      resource_type: 'image',
      folder: 'ai-generated-images',
      public_id: filename,
      format: 'png',
      transformation: [
        { quality: 'auto:good' },
        { fetch_format: 'auto' }
      ]
    });
    
    console.log(' Image uploaded to Cloudinary:', result.secure_url);
    return result.secure_url;
  } catch (error) {
    console.error(' Failed to upload image to Cloudinary:', error);
    console.error('Error details:', error);
    throw new Error('Failed to upload image to Cloudinary');
  }
};