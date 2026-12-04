/**
 * KomuniPH Lite - Server Entry Point
 * HTTP server, routing, and static file serving
 */

import { createServer } from 'http';
import { readFileSync, existsSync, statSync, createReadStream, realpathSync } from 'fs';
import { resolve, extname, relative, isAbsolute } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import config from './config.js';
import { initDatabase, closeDatabase, seedDefaultTheme, seedAdminUser, promoteDevAdmin } from './database.js';
import { requireAuth, requireAdmin } from './auth.js';
import { handleRegister, handleLogin, handleVerify, handleVerifyEmailLink, handleForgotPassword, handleResetPassword } from './auth.js';
import { handleAdminLogin, handleAdminChangePassword } from './adminAuth.js';
import { handleGetSettings, handleUpdateSettings } from './settings.js';
import { handleGetProfile, handleGetPublicProfile, handleUpdateProfile, handleUploadPhoto,
  handleUpdateTheme, handleUploadBackground, handleUploadProfileMp3, handleDeleteProfileMp3,
  handleGetProfileMp3PlayerDesign, handleSaveProfileMp3PlayerDesign, handleUploadProfileMp3PlayerImage } from './profile.js';
import { handleListDesigns, handleCreateDesign, handleGetDesign, handleUpdateDesign, handlePublishDesign, handleArchiveDesign } from './profileDesign.js';
import {
  handleListProjects,
  handleGetProject,
  handleCreateProject,
  handleUpdateProject,
  handleDuplicateProject,
  handleArchiveProject,
  handleRestoreProject,
  handleDeleteProject,
  handleSaveProjectVersion,
  handleListProjectVersions,
  handleGetProjectVersion,
  handleRestoreProjectVersion,
} from './creatorProjects.js';
import { handleListAssets, handleCreateAsset, handleGetAsset, handleUpdateAsset, handleSubmitAsset, handlePublishAsset, handleArchiveAsset } from './creatorAssets.js';
import { handleUploadCreatorMedia } from './creatorMedia.js';
import {
  handleListCreatorEffects,
  handleImportCreatorEffect,
  handleArchiveCreatorEffect,
} from './creatorEffects.js';
import {
  handleListLibraryItems,
  handleCreateLibraryItem,
  handleGetLibraryItem,
  handleUpdateLibraryItem,
  handleDeleteLibraryItem,
  handleBatchDeleteLibraryItems,
} from './creatorLibrary.js';
import { handleUploadCreatorAudio, handleListCreatorAudio, handleGetCreatorAudio } from './creatorAudio.js';
import { handleListMarketplaceAssets, handleGetMarketplaceAsset, handleListMarketplaceListings, handleCreateListing, handleGetListing, handleUpdateListing, handlePublishListing, handleArchiveListing, handleListOwnListings, handleCreatorSalesSummary, handleGetCoinShopProduct, handleBuyAsset, handleInstallAsset, handleListPurchasedAssets, handleCheckPurchased } from './marketplace.js';
import { handleGetTestimonials, handleCreateTestimonial, handleDeleteTestimonial, handleGetUserTestimonials } from './testimonials.js';
import { handleGetPhotos, handleUploadPhoto as handleGalleryUploadPhoto, handleDeletePhoto, handleGetOwnPhotos } from './gallery.js';
import { getAllLocations, getCountries, getCities, getBarangays } from './locations.js';
import {
  handleGetOwnAlbums,
  handleGetAlbums,
  handleGetAlbum,
  handleCreateAlbum,
  handleUpdateAlbum,
  handleDeleteAlbum,
  handleGetPhotosWithAlbum,
  handleGetProfilePicturesAlbum,
} from './albums.js';
import {
  handleListCommunities,
  handleDiscoverCommunities,
  handleRecommendedCommunities,
  handleGetCommunity,
  handleJoinCommunity,
  handleLeaveCommunity,
  handleGetCommunityMembers,
  handleGetCommunityPosts,
  handleCreateCommunityPost,
  handleGetProfileCommunities,
  handleGetElection,
  handleNominateCommunity,
  handleVoteCommunity,
  handleGetElectionHistory,
  handleFeaturePost,
  handleUnfeaturePost,
  handleGetCommunityEvents,
  handleCreateCommunityEvent,
  handleDeleteCommunityEvent,
  handleGetCommunityMedia,
  handleGetCommunityRules,
  handleCreateCommunityRule,
  handleUpdateCommunityRule,
  handleDeleteCommunityRule,
  handlePinPost,
  handleUnpinPost,
  handleCreateReport,
  handleGetReports,
  handleResolveReport,
  handleDismissReport,
  handleGetCommunitySettings,
  handleUpdateCommunitySettings,
  initCommunities,
} from './communities.js';
import {
  handleGetFeed,
  handleCreatePost,
  handleUpdatePost,
  handleDeletePost,
  handleLikePost,
  handleUnlikePost,
  handleGetComments,
  handleCreateComment,
  handleDeleteComment,
} from './feed.js';
import {
  handleCreateConversation,
  handleListConversations,
  handleGetMessages,
  handleSendMessage,
  handleGetUnreadCount,
  handleMarkConversationRead,
} from './messages.js';
import {
  handleGetWallet,
  handleGetTransactions,
  handleGetExchangeRate,
  handleGetPaymentAccounts,
  handleCreateTopup,
  handleGetTopups,
  handleGetTopupStatus,
  handlePaymongoWebhook,
  handleCreateWithdrawal,
  handleGetWithdrawals,
  handleAdminListTopups,
  handleAdminApproveTopup,
  handleAdminRejectTopup,
  handleAdminListWithdrawals,
  handleAdminApproveWithdrawal,
  handleAdminRejectWithdrawal,
  handleAdminCompleteWithdrawal,
  handleAdminCoinSummary,
  handleAdminAdjust,
  handleGiftCoins,
} from './coins.js';
import {
  handleListNotifications,
  handleGetUnreadNotificationCount,
  handleMarkNotificationRead,
  handleMarkAllNotificationsRead,
} from './notifications.js';
import { handleSearchUsers } from './users.js';
import { jsonResponse, errorResponse, matchRoute, parseQuery } from './utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const WEB_DIR = resolve(__dirname, '..', 'web');

// MIME types for static files
const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  // CREATOR-17: without this, uploaded MP3s would serve as
  // application/octet-stream and browsers would refuse to play them.
  '.mp3': 'audio/mpeg',
};

const UPLOADS_DIR = resolve(__dirname, '..', 'uploads');

// Map of upload path prefixes to their configured directories
const UPLOAD_DIRS = {
  '/uploads/profile': config.upload.profileDir,
  '/uploads/backgrounds': config.upload.backgroundDir,
  '/uploads/creator': config.upload.creatorDir,
  '/uploads/creator-effects': config.upload.creatorEffectDir,
  '/uploads/creator-audio': config.upload.creatorAudioDir,
  '/uploads/gallery': config.upload.profileDir.replace('profile', 'gallery'), // fallback
  '/uploads/gallery/thumbnails': config.upload.profileDir.replace('profile', 'gallery/thumbnails'), // fallback
};

/**
 * Simple in-memory rate limiter for audio endpoints.
 * Per-user buckets for authenticated requests, per-IP for unauthenticated.
 * Configurable via environment variables.
 */
const rateLimitConfig = {
  // Audio upload: stricter limit (writes are expensive)
  upload: {
    windowMs: parseInt(process.env.AUDIO_UPLOAD_RATE_WINDOW_MS || '60000', 10), // 1 minute
    maxRequests: parseInt(process.env.AUDIO_UPLOAD_RATE_MAX || '10', 10),       // 10 uploads/min
  },
  // Audio list/get: generous limit for playback/seeking
  read: {
    windowMs: parseInt(process.env.AUDIO_READ_RATE_WINDOW_MS || '60000', 10),   // 1 minute
    maxRequests: parseInt(process.env.AUDIO_READ_RATE_MAX || '120', 10),        // 120 reads/min
  },
};

// In-memory store: Map<key, { count, resetTime }>
const rateLimitStore = new Map();

/**
 * Get rate limit key from request.
 * Authenticated: user ID. Unauthenticated: IP address.
 */
function getRateLimitKey(req, user) {
  if (user && user.sub) {
    return `user:${user.sub}`;
  }
  // Only trust X-Forwarded-For when the server is explicitly configured behind a trusted proxy.
  // Otherwise, the caller can spoof the client IP and evade rate limits.
  const forwardedFor = config.server.trustProxy ? req.headers['x-forwarded-for'] : undefined;
  const ip = forwardedFor?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  return `ip:${ip}`;
}

/**
 * Check and increment rate limit counter.
 * Returns { allowed: boolean, retryAfter: number|null, limit: number, remaining: number, resetTime: number }
 */
function checkRateLimit(key, config) {
  const now = Date.now();
  const bucket = rateLimitStore.get(key);

  if (!bucket || now >= bucket.resetTime) {
    // New window
    const resetTime = now + config.windowMs;
    rateLimitStore.set(key, { count: 1, resetTime });
    return { allowed: true, retryAfter: null, limit: config.maxRequests, remaining: config.maxRequests - 1, resetTime };
  }

  if (bucket.count >= config.maxRequests) {
    const retryAfter = Math.ceil((bucket.resetTime - now) / 1000);
    return { allowed: false, retryAfter, limit: config.maxRequests, remaining: 0, resetTime: bucket.resetTime };
  }

  bucket.count++;
  return { allowed: true, retryAfter: null, limit: config.maxRequests, remaining: config.maxRequests - bucket.count, resetTime: bucket.resetTime };
}

/**
 * Apply rate limit headers to response.
 */
function setRateLimitHeaders(res, info) {
  res.setHeader('X-RateLimit-Limit', String(info.limit));
  res.setHeader('X-RateLimit-Remaining', String(info.remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(info.resetTime / 1000)));
  if (info.retryAfter !== null) {
    res.setHeader('Retry-After', String(info.retryAfter));
  }
}

/**
 * Rate limiter middleware for audio endpoints.
 * type: 'upload' | 'read'
 */
function audioRateLimit(type) {
  const config = rateLimitConfig[type] || rateLimitConfig.read;
  return (req, res, user) => {
    const key = getRateLimitKey(req, user);
    const result = checkRateLimit(key, config);
    setRateLimitHeaders(res, result);
    return result.allowed;
  };
}

// Periodic cleanup of expired buckets (every 5 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateLimitStore.entries()) {
    if (now >= bucket.resetTime) {
      rateLimitStore.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();

/**
 * Serve static files from the web directory
 */
function serveStatic(req, res) {
  let filePath = req.url.split('?')[0];
  if (filePath === '/' || filePath === '') {
    filePath = '/index.html';
  }

  const fullPath = resolve(WEB_DIR, filePath.slice(1));

  // Security: prevent directory traversal
  if (!fullPath.startsWith(WEB_DIR)) {
    errorResponse(res, 403, 'Forbidden');
    return true;
  }

  if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
    return false;
  }

  const ext = extname(fullPath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  try {
    const content = readFileSync(fullPath);
    // No caching headers were being sent at all, so browsers were free to
    // reuse a previously cached copy of index.html/app.js/profile.js/
    // styles.css indefinitely (even across normal reloads), which is why
    // fixes saved to disk were not always visible in the browser. These
    // are small, frequently-edited app files, not versioned/hashed build
    // output, so always revalidate instead of letting the browser guess.
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
    res.end(content);
  } catch (err) {
    errorResponse(res, 500, 'Error reading file');
  }

  return true;
}

/**
 * Handle API requests
 */
async function handleApi(req, res) {
  const { path } = parseQuery(req.url);
  const method = req.method;

  // Health check
  if (method === 'GET' && path === '/api/health') {
    return jsonResponse(res, 200, { status: 'ok', version: config.app.version });
  }

  // Auth routes
  if (method === 'POST' && path === '/api/auth/register') {
    return handleRegister(req, res);
  }
  if (method === 'POST' && path === '/api/auth/login') {
    return handleLogin(req, res);
  }

  // Locations routes
  if (method === 'GET' && path === '/api/locations') {
    return jsonResponse(res, 200, getAllLocations());
  }
  if (method === 'GET' && path === '/api/locations/countries') {
    return jsonResponse(res, 200, getCountries());
  }
  const citiesMatch = matchRoute('/api/locations/cities/:country', path);
  if (method === 'GET' && citiesMatch) {
    return jsonResponse(res, 200, getCities(citiesMatch.country));
  }
  const barangaysMatch = matchRoute('/api/locations/barangays/:country/:city', path);
  if (method === 'GET' && barangaysMatch) {
    return jsonResponse(res, 200, getBarangays(barangaysMatch.country, barangaysMatch.city));
  }
  if (method === 'POST' && path === '/api/auth/verify') {
    return handleVerify(req, res);
  }
  if (method === 'GET' && path === '/api/auth/verify-email') {
    return handleVerifyEmailLink(req, res);
  }
  if (method === 'POST' && path === '/api/auth/forgot-password') {
    return handleForgotPassword(req, res);
  }
  if (method === 'POST' && path === '/api/auth/reset-password') {
    return handleResetPassword(req, res);
  }

  // Admin auth routes (no auth for login, admin auth for change-password)
  if (method === 'POST' && path === '/api/admin/login') {
    return handleAdminLogin(req, res);
  }
  if (method === 'POST' && path === '/api/admin/change-password') {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminChangePassword(req, res, user);
  }

  // Profile routes (auth required)
  if (method === 'GET' && path === '/api/profile') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetProfile(req, res, user);
  }
  if (method === 'PATCH' && path === '/api/profile') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleUpdateProfile(req, res, user);
  }
  if (method === 'POST' && path === '/api/profile/photo') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleUploadPhoto(req, res, user);
  }
  if (method === 'PATCH' && path === '/api/profile/theme') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleUpdateTheme(req, res, user);
  }
   if (method === 'POST' && path === '/api/profile/background') {
     const user = requireAuth(req, res);
     if (!user) return;
     return handleUploadBackground(req, res, user);
   }
  if (method === 'POST' && path === '/api/profile/mp3') {
    const user = requireAdmin(req, res);
    if (!user) return;
    if (!audioRateLimit('upload')(req, res, user)) {
      return errorResponse(res, 429, 'Too Many Requests');
    }
    return handleUploadProfileMp3(req, res, user);
  }
  if (method === 'DELETE' && path === '/api/profile/mp3') {
    const user = requireAdmin(req, res);
    if (!user) return;
    if (!audioRateLimit('upload')(req, res, user)) {
      return errorResponse(res, 429, 'Too Many Requests');
    }
    return handleDeleteProfileMp3(req, res, user);
  }
  if (method === 'GET' && path === '/api/profile/mp3/player-design') {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleGetProfileMp3PlayerDesign(req, res, user);
  }
  if (method === 'PUT' && path === '/api/profile/mp3/player-design') {
    const user = requireAdmin(req, res);
    if (!user) return;
    if (!audioRateLimit('upload')(req, res, user)) {
      return errorResponse(res, 429, 'Too Many Requests');
    }
    return handleSaveProfileMp3PlayerDesign(req, res, user);
  }
  if (method === 'POST' && path === '/api/profile/mp3/player-image') {
    const user = requireAdmin(req, res);
    if (!user) return;
    if (!audioRateLimit('upload')(req, res, user)) {
      return errorResponse(res, 429, 'Too Many Requests');
    }
    return handleUploadProfileMp3PlayerImage(req, res, user);
  }

// Testimonials routes
   const testimonialsMatch = matchRoute('/api/profiles/:username/testimonials', path);
   if (method === 'GET' && testimonialsMatch) {
     return handleGetTestimonials(req, res, testimonialsMatch);
   }

   if (method === 'POST' && path === '/api/testimonials') {
     const user = requireAuth(req, res);
     if (!user) return;
     return handleCreateTestimonial(req, res, user);
   }

   const testimonialMatch = matchRoute('/api/testimonials/:id', path);
   if (method === 'DELETE' && testimonialMatch) {
     const user = requireAuth(req, res);
     if (!user) return;
     return handleDeleteTestimonial(req, res, user, testimonialMatch);
   }

   // Photo Gallery routes
   const photosMatch = matchRoute('/api/profiles/:username/photos', path);
   if (method === 'GET' && photosMatch) {
     return handleGetPhotosWithAlbum(req, res, photosMatch);
   }

   if (method === 'POST' && path === '/api/profile/photos') {
     const user = requireAuth(req, res);
     if (!user) return;
     return handleGalleryUploadPhoto(req, res, user);
   }

   const ownPhotosMatch = matchRoute('/api/profile/photos', path);
   if (method === 'GET' && ownPhotosMatch) {
     const user = requireAuth(req, res);
     if (!user) return;
     return handleGetOwnPhotos(req, res, user);
   }

const photoMatch = matchRoute('/api/profile/photos/:id', path);
    if (method === 'DELETE' && photoMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleDeletePhoto(req, res, user, photoMatch);
    }

    // Album routes (public)
    const albumsMatch = matchRoute('/api/profiles/:username/albums', path);
    if (method === 'GET' && albumsMatch) {
      return handleGetAlbums(req, res, albumsMatch);
    }

    const albumMatch = matchRoute('/api/profiles/:username/albums/:albumId', path);
    if (method === 'GET' && albumMatch) {
      return handleGetAlbum(req, res, albumMatch);
    }

    // Album routes (owner only)
    if (method === 'GET' && path === '/api/profile/albums') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleGetOwnAlbums(req, res, user);
    }

    if (method === 'POST' && path === '/api/profile/albums') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleCreateAlbum(req, res, user);
    }

    const ownAlbumMatch = matchRoute('/api/profile/albums/:id', path);
    if (method === 'PATCH' && ownAlbumMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleUpdateAlbum(req, res, user, ownAlbumMatch);
    }
    if (method === 'DELETE' && ownAlbumMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleDeleteAlbum(req, res, user, ownAlbumMatch);
    }

    // Profile pictures album (owner only)
    if (method === 'GET' && path === '/api/profile/profile-pictures-album') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleGetProfilePicturesAlbum(req, res, user);
    }

    // Photos with album filter
    const photosWithAlbumMatch = matchRoute('/api/profiles/:username/photos', path);
    if (method === 'GET' && photosWithAlbumMatch) {
      return handleGetPhotosWithAlbum(req, res, photosWithAlbumMatch);
    }

    // Public profile communities (public, matches the public profile endpoint).
    // Registered before the single-segment public profile route; matchRoute
    // requires an exact segment count so the two cannot shadow each other.
    const profileCommunitiesMatch = matchRoute('/api/profile/:username/communities', path);
    if (method === 'GET' && profileCommunitiesMatch) {
      return handleGetProfileCommunities(req, res, profileCommunitiesMatch);
    }

    // CREATOR-01A Profile design engine (auth required). Registered before the
    // single-segment public profile route so GET /api/profile/design is never
    // mistaken for a profile named "design".
    if (method === 'GET' && path === '/api/profile/design') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListDesigns(req, res, user);
    }
    if (method === 'POST' && path === '/api/profile/design') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleCreateDesign(req, res, user);
    }
    const designMatch = matchRoute('/api/profile/design/:id', path);
    if (method === 'GET' && designMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleGetDesign(req, res, user, designMatch);
    }
    if (method === 'PATCH' && designMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleUpdateDesign(req, res, user, designMatch);
    }
    const designPublishMatch = matchRoute('/api/profile/design/:id/publish', path);
    if (method === 'POST' && designPublishMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handlePublishDesign(req, res, user, designPublishMatch);
    }
    const designArchiveMatch = matchRoute('/api/profile/design/:id/archive', path);
    if (method === 'POST' && designArchiveMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleArchiveDesign(req, res, user, designArchiveMatch);
    }

    // CREATOR-14: Creator Studio Project Manager
    // Registered before the generic /api/creator/assets route so "projects" is not
    // mistaken for an asset id.
    if (method === 'GET' && path === '/api/creator/projects') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListProjects(req, res, user);
    }
    if (method === 'POST' && path === '/api/creator/projects') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleCreateProject(req, res, user);
    }
    const projectMatch = matchRoute('/api/creator/projects/:id', path);
    if (method === 'GET' && projectMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleGetProject(req, res, user, projectMatch);
    }
    if (method === 'PATCH' && projectMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleUpdateProject(req, res, user, projectMatch);
    }
    const projectDuplicateMatch = matchRoute('/api/creator/projects/:id/duplicate', path);
    if (method === 'POST' && projectDuplicateMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleDuplicateProject(req, res, user, projectDuplicateMatch);
    }
    const projectArchiveMatch = matchRoute('/api/creator/projects/:id/archive', path);
    if (method === 'POST' && projectArchiveMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleArchiveProject(req, res, user, projectArchiveMatch);
    }
    const projectRestoreMatch = matchRoute('/api/creator/projects/:id/restore', path);
    if (method === 'POST' && projectRestoreMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleRestoreProject(req, res, user, projectRestoreMatch);
    }

    // CREATOR-15: Version History. Explicit save, history list,
    // per-version snapshot and restore. Registered with the other
    // project routes, before the generic /api/creator/assets route.
    const projectSaveMatch = matchRoute('/api/creator/projects/:id/save', path);
    if (method === 'POST' && projectSaveMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleSaveProjectVersion(req, res, user, projectSaveMatch);
    }
    const projectVersionsMatch = matchRoute('/api/creator/projects/:id/versions', path);
    if (method === 'GET' && projectVersionsMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListProjectVersions(req, res, user, projectVersionsMatch);
    }
    const projectVersionMatch = matchRoute('/api/creator/projects/:id/versions/:version', path);
    if (method === 'GET' && projectVersionMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleGetProjectVersion(req, res, user, projectVersionMatch);
    }
    const projectVersionRestoreMatch = matchRoute('/api/creator/projects/:id/versions/:version/restore', path);
    if (method === 'POST' && projectVersionRestoreMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleRestoreProjectVersion(req, res, user, projectVersionRestoreMatch);
    }
    if (method === 'DELETE' && projectMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleDeleteProject(req, res, user, projectMatch);
    }

    // CREATOR-05: real purchase statistics for the authenticated creator.
    // Registered before the generic /api/creator/assets/:id route, which
    // would otherwise match "sales" as an asset id (same segment count).
    if (method === 'GET' && path === '/api/creator/assets/sales') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleCreatorSalesSummary(req, res, user);
    }

    // CREATOR-06 creator media upload (auth required). Local image upload
    // for Creator Studio image/sticker components; responds with the
    // application URL to store in the component config.
    if (method === 'POST' && path === '/api/creator/media') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleUploadCreatorMedia(req, res, user);
    }

    // CREATOR-12 Profile Background Effects (auth required). A .kpeffect is an
    // UNTRUSTED package: every entry, the manifest, the effect definition and
    // every asset are validated server-side before anything is written, and the
    // stored definition is declarative data only — no creator JavaScript, CSS or
    // markup is ever accepted or executed.
    if (method === 'GET' && path === '/api/creator/effects') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListCreatorEffects(req, res, user);
    }
    if (method === 'POST' && path === '/api/creator/effects/import') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleImportCreatorEffect(req, res, user);
    }
    const archiveEffectMatch = path.match(/^\/api\/creator\/effects\/([A-Za-z0-9_-]{6,64})\/archive$/);
    if (method === 'POST' && archiveEffectMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleArchiveCreatorEffect(req, res, user, archiveEffectMatch[1]);
    }

    // CREATOR-02 creator assets (auth required). Ownership is derived from the
    // authenticated user inside the handlers; cross-user reads 404 and archive
    // additionally accepts an existing admin via requireAdmin.
    if (method === 'GET' && path === '/api/creator/assets') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListAssets(req, res, user);
    }
    if (method === 'POST' && path === '/api/creator/assets') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleCreateAsset(req, res, user);
    }
    const creatorAssetMatch = matchRoute('/api/creator/assets/:id', path);
    if (method === 'GET' && creatorAssetMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleGetAsset(req, res, user, creatorAssetMatch);
    }
    if (method === 'PATCH' && creatorAssetMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleUpdateAsset(req, res, user, creatorAssetMatch);
    }
    const creatorAssetSubmitMatch = matchRoute('/api/creator/assets/:id/submit', path);
    if (method === 'POST' && creatorAssetSubmitMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleSubmitAsset(req, res, user, creatorAssetSubmitMatch);
    }
    const creatorAssetPublishMatch = matchRoute('/api/creator/assets/:id/publish', path);
    if (method === 'POST' && creatorAssetPublishMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handlePublishAsset(req, res, user, creatorAssetPublishMatch);
    }
    const creatorAssetArchiveMatch = matchRoute('/api/creator/assets/:id/archive', path);
    if (method === 'POST' && creatorAssetArchiveMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleArchiveAsset(req, res, user, creatorAssetArchiveMatch);
    }

    // CREATOR-16: Persistent Asset Library (auth required). A creator-scoped
    // registry of reusable asset references across projects. Items reference
    // existing assets (images, backgrounds, stickers, effects, projects, creator
    // assets) without duplicating them. Cross-user access returns 404.
    if (method === 'GET' && path === '/api/creator/library') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListLibraryItems(req, res, user);
    }
    if (method === 'POST' && path === '/api/creator/library') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleCreateLibraryItem(req, res, user);
    }
    const libraryItemMatch = matchRoute('/api/creator/library/:id', path);
    if (method === 'GET' && libraryItemMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleGetLibraryItem(req, res, user, libraryItemMatch);
    }
    if (method === 'PATCH' && libraryItemMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleUpdateLibraryItem(req, res, user, libraryItemMatch);
    }
    if (method === 'DELETE' && libraryItemMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleDeleteLibraryItem(req, res, user, libraryItemMatch);
    }
    if (method === 'POST' && path === '/api/creator/library/batch-delete') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleBatchDeleteLibraryItems(req, res, user);
    }

    // CREATOR-17: Creator Studio MP3 Music Player (auth required). Uploads and
    // a creator-scoped list of the caller's own tracks. Ownership comes from the
    // token inside the handlers; a single-track fetch of another creator's id
    // returns 404. The bytes are served back by the /uploads static route as
    // audio/mpeg (see MIME_TYPES).
    if (method === 'GET' && path === '/api/creator/audio') {
      const user = requireAuth(req, res);
      if (!user) return;
      if (!audioRateLimit('read')(req, res, user)) {
        return errorResponse(res, 429, 'Too Many Requests');
      }
      return handleListCreatorAudio(req, res, user);
    }
    if (method === 'POST' && path === '/api/creator/audio') {
      const user = requireAuth(req, res);
      if (!user) return;
      if (!audioRateLimit('upload')(req, res, user)) {
        return errorResponse(res, 429, 'Too Many Requests');
      }
      return handleUploadCreatorAudio(req, res, user);
    }
    const creatorAudioMatch = matchRoute('/api/creator/audio/:id', path);
    if (method === 'GET' && creatorAudioMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      if (!audioRateLimit('read')(req, res, user)) {
        return errorResponse(res, 429, 'Too Many Requests');
      }
      return handleGetCreatorAudio(req, res, user, creatorAudioMatch);
    }

    // CREATOR-03 Marketplace asset discovery (Coin Shop catalog).
    // List requires auth; single-asset detail is PUBLIC so shared links
    // (#/coin-shop/product/:id) open the exact product for logged-out
    // visitors. Drafts/archived are never exposed (published-only).
    if (method === 'GET' && path === '/api/marketplace/assets') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListMarketplaceAssets(req, res, user);
    }
    const marketplaceAssetMatch = matchRoute('/api/marketplace/assets/:id', path);
    if (method === 'GET' && marketplaceAssetMatch) {
      return handleGetMarketplaceAsset(req, res, null, marketplaceAssetMatch);
    }

    // CREATOR-03 Coin Shop product detail is PUBLIC for share links.
    // Buy action below still requires authentication.
    const coinShopProductMatch = matchRoute('/api/coin-shop/products/:id', path);
    if (method === 'GET' && coinShopProductMatch) {
      return handleGetCoinShopProduct(req, res, null, coinShopProductMatch);
    }
    const coinShopBuyMatch = matchRoute('/api/coin-shop/buy/:id', path);
    if (method === 'POST' && coinShopBuyMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleBuyAsset(req, res, user, coinShopBuyMatch);
    }
    // CREATOR-04: install a purchased asset into the buyer's own state.
    const coinShopInstallMatch = matchRoute('/api/coin-shop/install/:id', path);
    if (method === 'POST' && coinShopInstallMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleInstallAsset(req, res, user, coinShopInstallMatch);
    }

    // CREATOR-03 Purchased assets (buyer ownership).
    if (method === 'GET' && path === '/api/coin-shop/purchases') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListPurchasedAssets(req, res, user);
    }
    const purchasedCheckMatch = matchRoute('/api/coin-shop/purchased/:id', path);
    if (method === 'GET' && purchasedCheckMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleCheckPurchased(req, res, user, purchasedCheckMatch);
    }

    // CREATOR-03 Normal Marketplace listings.
    if (method === 'GET' && path === '/api/marketplace/listings') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListMarketplaceListings(req, res, user);
    }
    if (method === 'POST' && path === '/api/marketplace/listings') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleCreateListing(req, res, user);
    }
    // CREATOR-04 seller dashboard: owner-scoped listings + counts.
    // Registered before the generic :id route.
    if (method === 'GET' && path === '/api/marketplace/my-listings') {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleListOwnListings(req, res, user);
    }
    const listingMatch = matchRoute('/api/marketplace/listings/:id', path);
    if (method === 'GET' && listingMatch) {
      return handleGetListing(req, res, null, listingMatch);
    }
    if (method === 'PATCH' && listingMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleUpdateListing(req, res, user, listingMatch);
    }
    const listingPublishMatch = matchRoute('/api/marketplace/listings/:id/publish', path);
    if (method === 'POST' && listingPublishMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handlePublishListing(req, res, user, listingPublishMatch);
    }
    // CREATOR-04: archive a listing (draft/published -> archived).
    const listingArchiveMatch = matchRoute('/api/marketplace/listings/:id/archive', path);
    if (method === 'POST' && listingArchiveMatch) {
      const user = requireAuth(req, res);
      if (!user) return;
      return handleArchiveListing(req, res, user, listingArchiveMatch);
    }

    // Public profile by username
  const publicProfileMatch = matchRoute('/api/profile/:username', path);
  if (method === 'GET' && publicProfileMatch) {
    return handleGetPublicProfile(req, res, publicProfileMatch);
  }

  // Feed routes (auth required)
  if (method === 'GET' && path === '/api/feed') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetFeed(req, res, user);
  }

  if (method === 'POST' && path === '/api/feed/posts') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleCreatePost(req, res, user);
  }

  // Update/Delete post
  const postMatch = matchRoute('/api/feed/posts/:id', path);
  if (method === 'PATCH' && postMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleUpdatePost(req, res, user, postMatch);
  }
  if (method === 'DELETE' && postMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleDeletePost(req, res, user, postMatch);
  }

  // Like/Unlike post
  const likeMatch = matchRoute('/api/feed/posts/:id/like', path);
  if (method === 'POST' && likeMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleLikePost(req, res, user, likeMatch);
  }
  if (method === 'DELETE' && likeMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleUnlikePost(req, res, user, likeMatch);
  }

  // Comments
  const commentsMatch = matchRoute('/api/feed/posts/:id/comments', path);
  if (method === 'GET' && commentsMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetComments(req, res, user, commentsMatch);
  }
  if (method === 'POST' && commentsMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleCreateComment(req, res, user, commentsMatch);
  }

  const deleteCommentMatch = matchRoute('/api/feed/comments/:id', path);
  if (method === 'DELETE' && deleteCommentMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleDeleteComment(req, res, user, deleteCommentMatch);
  }

  // Messaging routes (auth required)
  if (method === 'POST' && path === '/api/messages/conversations') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleCreateConversation(req, res, user);
  }
  if (method === 'GET' && path === '/api/messages/conversations') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleListConversations(req, res, user);
  }

  const messagesMatch = matchRoute('/api/messages/conversations/:id/messages', path);
  if (method === 'GET' && messagesMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetMessages(req, res, user, messagesMatch);
  }
  if (method === 'POST' && messagesMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleSendMessage(req, res, user, messagesMatch);
  }

  // Mark conversation read
  const readMatch = matchRoute('/api/messages/conversations/:id/read', path);
  if (method === 'POST' && readMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleMarkConversationRead(req, res, user, readMatch);
  }

  // Unread count
  if (method === 'GET' && path === '/api/messages/unread-count') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetUnreadCount(req, res, user);
  }

  // Community routes (auth required)
  // COMMUNITY-04: discovery routes must be registered before the generic
  // /api/communities/:id route so "discover"/"recommended" are not treated
  // as community ids.
  if (method === 'GET' && path === '/api/communities/discover') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleDiscoverCommunities(req, res, user);
  }
  if (method === 'GET' && path === '/api/communities/recommended') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleRecommendedCommunities(req, res, user);
  }
  if (method === 'GET' && path === '/api/communities') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleListCommunities(req, res, user);
  }

  const communityMatch = matchRoute('/api/communities/:id', path);
  if (method === 'GET' && communityMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetCommunity(req, res, user, communityMatch);
  }

  const communityJoinMatch = matchRoute('/api/communities/:id/join', path);
  if (method === 'POST' && communityJoinMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleJoinCommunity(req, res, user, communityJoinMatch);
  }

  const communityLeaveMatch = matchRoute('/api/communities/:id/leave', path);
  if (method === 'POST' && communityLeaveMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleLeaveCommunity(req, res, user, communityLeaveMatch);
  }

  const communityMembersMatch = matchRoute('/api/communities/:id/members', path);
  if (method === 'GET' && communityMembersMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetCommunityMembers(req, res, user, communityMembersMatch);
  }

  const communityPostsMatch = matchRoute('/api/communities/:id/posts', path);
  if (method === 'POST' && communityPostsMatch) {
    // COMMUNITY-05: multipart post creation (optional photo/video media).
    const user = requireAuth(req, res);
    if (!user) return;
    return handleCreateCommunityPost(req, res, user, communityPostsMatch);
  }
  if (method === 'GET' && communityPostsMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetCommunityPosts(req, res, user, communityPostsMatch);
  }

  const communityMediaMatch = matchRoute('/api/communities/:id/media', path);
  if (method === 'GET' && communityMediaMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetCommunityMedia(req, res, user, communityMediaMatch);
  }

  // Community events
  const communityEventsMatch = matchRoute('/api/communities/:id/events', path);
  if (method === 'GET' && communityEventsMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetCommunityEvents(req, res, user, communityEventsMatch);
  }
  if (method === 'POST' && communityEventsMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleCreateCommunityEvent(req, res, user, communityEventsMatch);
  }
  const communityEventDeleteMatch = matchRoute('/api/communities/:id/events/:eventId', path);
  if (method === 'DELETE' && communityEventDeleteMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleDeleteCommunityEvent(req, res, user, communityEventDeleteMatch);
  }

  // Monthly moderator election
  const electionHistoryMatch = matchRoute('/api/communities/:id/election/history', path);
  if (method === 'GET' && electionHistoryMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetElectionHistory(req, res, user, electionHistoryMatch);
  }
  const electionMatch = matchRoute('/api/communities/:id/election', path);
  if (method === 'GET' && electionMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetElection(req, res, user, electionMatch);
  }
  const electionNominateMatch = matchRoute('/api/communities/:id/election/nominate', path);
  if (method === 'POST' && electionNominateMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleNominateCommunity(req, res, user, electionNominateMatch);
  }
  const electionVoteMatch = matchRoute('/api/communities/:id/election/vote', path);
  if (method === 'POST' && electionVoteMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleVoteCommunity(req, res, user, electionVoteMatch);
  }

  // Featured posts moderation
  const featureMatch = matchRoute('/api/communities/:id/posts/:postId/feature', path);
  if (method === 'POST' && featureMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleFeaturePost(req, res, user, featureMatch);
  }
  if (method === 'DELETE' && featureMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleUnfeaturePost(req, res, user, featureMatch);
  }

  // Community rules
  const rulesMatch = matchRoute('/api/communities/:id/rules', path);
  if (method === 'GET' && rulesMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetCommunityRules(req, res, user, rulesMatch);
  }
  if (method === 'POST' && rulesMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleCreateCommunityRule(req, res, user, rulesMatch);
  }
  const ruleMatch = matchRoute('/api/communities/:id/rules/:ruleId', path);
  if (method === 'PUT' && ruleMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleUpdateCommunityRule(req, res, user, ruleMatch);
  }
  if (method === 'DELETE' && ruleMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleDeleteCommunityRule(req, res, user, ruleMatch);
  }

  // Pinned posts
  const pinMatch = matchRoute('/api/communities/:id/posts/:postId/pin', path);
  if (method === 'POST' && pinMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handlePinPost(req, res, user, pinMatch);
  }
  const unpinMatch = matchRoute('/api/communities/:id/posts/:postId/unpin', path);
  if (method === 'POST' && unpinMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleUnpinPost(req, res, user, unpinMatch);
  }

  // Reports
  const reportsMatch = matchRoute('/api/communities/:id/reports', path);
  if (method === 'GET' && reportsMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetReports(req, res, user, reportsMatch);
  }
  if (method === 'POST' && reportsMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleCreateReport(req, res, user, reportsMatch);
  }
  const reportResolveMatch = matchRoute('/api/communities/:id/reports/:reportId/resolve', path);
  if (method === 'POST' && reportResolveMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleResolveReport(req, res, user, reportResolveMatch);
  }
  const reportDismissMatch = matchRoute('/api/communities/:id/reports/:reportId/dismiss', path);
  if (method === 'POST' && reportDismissMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleDismissReport(req, res, user, reportDismissMatch);
  }

  // Settings
  const settingsMatch = matchRoute('/api/communities/:id/settings', path);
  if (method === 'GET' && settingsMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetCommunitySettings(req, res, user, settingsMatch);
  }
  if (method === 'PUT' && settingsMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleUpdateCommunitySettings(req, res, user, settingsMatch);
  }

  // COINS-01: Coin economy routes
  if (method === 'GET' && path === '/api/coins/wallet') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetWallet(req, res, user);
  }
  if (method === 'GET' && path === '/api/coins/transactions') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetTransactions(req, res, user);
  }
  if (method === 'GET' && path === '/api/coins/exchange-rate') {
    return handleGetExchangeRate(req, res);
  }
  if (method === 'GET' && path === '/api/coins/payment-accounts') {
    return handleGetPaymentAccounts(req, res);
  }
  // PayMongo webhook — no auth required; verified by signature
  if (method === 'POST' && path === '/api/coins/paymongo/webhook') {
    return handlePaymongoWebhook(req, res);
  }
  if (method === 'POST' && path === '/api/coins/topup') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleCreateTopup(req, res, user);
  }
  if (method === 'GET' && path === '/api/coins/topups') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetTopups(req, res, user);
  }
  const topupStatusMatch = matchRoute('/api/coins/topup/status/:id', path);
  if (method === 'GET' && topupStatusMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetTopupStatus(req, res, user, topupStatusMatch);
  }
  if (method === 'POST' && path === '/api/coins/withdraw') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleCreateWithdrawal(req, res, user);
  }
  if (method === 'GET' && path === '/api/coins/withdrawals') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetWithdrawals(req, res, user);
  }
  // COINS-02: Gift Coins (user-to-user transfer + receiver notification)
  if (method === 'POST' && path === '/api/coins/gift') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGiftCoins(req, res, user);
  }

  // COINS-02: Notifications (receiver inbox for gift + future events)
  if (method === 'GET' && path === '/api/notifications/unread-count') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleGetUnreadNotificationCount(req, res, user);
  }
  if (method === 'GET' && path === '/api/notifications') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleListNotifications(req, res, user);
  }
  if (method === 'POST' && path === '/api/notifications/read-all') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleMarkAllNotificationsRead(req, res, user);
  }
  const notificationReadMatch = matchRoute('/api/notifications/:id/read', path);
  if (method === 'POST' && notificationReadMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleMarkNotificationRead(req, res, user, notificationReadMatch);
  }

  // COINS-02: Recipient search for gifting (public profile fields only)
  if (method === 'GET' && path === '/api/users/search') {
    const user = requireAuth(req, res);
    if (!user) return;
    return handleSearchUsers(req, res, user);
  }

  // Admin settings routes (admin only)
  if (method === 'GET' && path === '/api/admin/settings') {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleGetSettings(req, res);
  }
  if (method === 'PUT' && path === '/api/admin/settings') {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleUpdateSettings(req, res);
  }

  // COINS-01: Admin coin economy routes (admin only)
  if (method === 'GET' && path === '/api/admin/coins/summary') {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminCoinSummary(req, res);
  }
  if (method === 'POST' && path === '/api/admin/coins/adjust') {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminAdjust(req, res);
  }
  if (method === 'GET' && path === '/api/admin/coins/topups') {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminListTopups(req, res);
  }
  const adminTopupApproveMatch = matchRoute('/api/admin/coins/topups/:id/approve', path);
  if (method === 'POST' && adminTopupApproveMatch) {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminApproveTopup(req, res, adminTopupApproveMatch);
  }
  const adminTopupRejectMatch = matchRoute('/api/admin/coins/topups/:id/reject', path);
  if (method === 'POST' && adminTopupRejectMatch) {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminRejectTopup(req, res, adminTopupRejectMatch);
  }
  if (method === 'GET' && path === '/api/admin/coins/withdrawals') {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminListWithdrawals(req, res);
  }
  const adminWithdrawalApproveMatch = matchRoute('/api/admin/coins/withdrawals/:id/approve', path);
  if (method === 'POST' && adminWithdrawalApproveMatch) {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminApproveWithdrawal(req, res, adminWithdrawalApproveMatch);
  }
  const adminWithdrawalRejectMatch = matchRoute('/api/admin/coins/withdrawals/:id/reject', path);
  if (method === 'POST' && adminWithdrawalRejectMatch) {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminRejectWithdrawal(req, res, adminWithdrawalRejectMatch);
  }
  const adminWithdrawalCompleteMatch = matchRoute('/api/admin/coins/withdrawals/:id/complete', path);
  if (method === 'POST' && adminWithdrawalCompleteMatch) {
    const user = requireAdmin(req, res);
    if (!user) return;
    return handleAdminCompleteWithdrawal(req, res, adminWithdrawalCompleteMatch);
  }

  // 404 for unknown API routes
  errorResponse(res, 404, 'API endpoint not found');
}

/**
 * Serve audio file with HTTP Range support for MP3 seeking.
 * Only handles single byte ranges (not multipart).
 */
function serveAudioRange(req, res, filePath, contentType) {
  const fileSize = statSync(filePath).size;
  const rangeHeader = req.headers.range || '';

  // Parse Range header: bytes=start-end, bytes=start-, bytes=-suffix
  const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
  if (!rangeMatch) {
    res.setHeader('Accept-Ranges', 'bytes');
    return errorResponse(res, 400, 'Invalid Range header');
  }

  let start = rangeMatch[1] ? parseInt(rangeMatch[1], 10) : 0;
  let end = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : fileSize - 1;

  // Handle suffix-byte-range: bytes=-N (last N bytes)
  if (!rangeMatch[1] && rangeMatch[2]) {
    start = Math.max(0, fileSize - end);
    end = fileSize - 1;
  }

  // Validate range
  if (start >= fileSize || end >= fileSize || start > end) {
    res.setHeader('Content-Range', `bytes */${fileSize}`);
    res.setHeader('Accept-Ranges', 'bytes');
    return errorResponse(res, 416, 'Range Not Satisfiable');
  }

  const chunkSize = end - start + 1;

  // Handle HEAD request - headers only, no body
  if (req.method === 'HEAD') {
    res.writeHead(206, {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Content-Length': String(chunkSize),
    });
    res.end();
    return;
  }

  // Stream the requested range
  const stream = createReadStream(filePath, { start, end });

  res.writeHead(206, {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Content-Range': `bytes ${start}-${end}/${fileSize}`,
    'Content-Length': String(chunkSize),
  });

  stream.pipe(res);

  // Clean up on client disconnect
  req.on('close', () => {
    if (!res.writableEnded) {
      stream.destroy();
    }
  });

  stream.on('error', (err) => {
    if (!res.writableEnded) {
      errorResponse(res, 500, 'Error streaming file');
    }
  });
}

/**
 * Main request handler
 */
async function handleRequest(req, res) {
  // CORS headers: echo a single trusted origin when the request matches the configured allow-list.
  const requestOrigin = req.headers.origin;
  if (requestOrigin && config.cors.origins.includes(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  // Handle preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    // API routes
    if (req.url.startsWith('/api/')) {
      return await handleApi(req, res);
    }

    // Uploads static files
    if (req.url.startsWith('/uploads/')) {
      const uploadPath = req.url.split('?')[0];

      // Determine which upload directory to use based on path prefix.
      // Sort prefixes by length (longest first) to match most specific path first.
      const sortedPrefixes = Object.entries(UPLOAD_DIRS).sort((a, b) => b[0].length - a[0].length);

      let baseDir = UPLOADS_DIR;
      let pathPrefix = '';
      for (const [prefix, dir] of sortedPrefixes) {
        if (uploadPath.startsWith(prefix)) {
          baseDir = resolve(__dirname, '..', dir);
          pathPrefix = prefix;
          break;
        }
      }

      // Remove the path prefix (e.g., '/uploads/creator-audio/') to get relative path.
      // Decode any percent-encoded traversal attempts before resolving and check the
      // filesystem boundary using a path-relative comparison instead of string-prefix logic.
      const rawRelativePath = uploadPath.slice(pathPrefix.length + 1); // +1 for leading '/'
      let relativePath;
      try {
        relativePath = decodeURIComponent(rawRelativePath);
      } catch {
        // Reject malformed URI encoding rather than attempting an unsafe path.
        return errorResponse(res, 400, 'Invalid path');
      }

      const resolvedBaseDir = existsSync(baseDir) ? realpathSync(baseDir) : resolve(baseDir);
      const fullUploadPath = resolve(resolvedBaseDir, relativePath);
      const relativeToBase = relative(resolvedBaseDir, fullUploadPath);
      const isContained = relativeToBase === '' || (
        !relativeToBase.startsWith('..') &&
        !isAbsolute(relativeToBase)
      );

      if (!isContained || !existsSync(fullUploadPath) || !statSync(fullUploadPath).isFile()) {
        if (pathPrefix) {
          return errorResponse(res, 404, 'Not Found');
        }
        // Not found in this upload directory, continue to other handlers
      } else {
        const ext = extname(fullUploadPath);
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        // HTTP Range support for creator-audio files (MP3 seeking)
        const isAudioFile = ext === '.mp3' && uploadPath.startsWith('/uploads/creator-audio/');
        const rangeHeader = req.headers.range || req.headers.Range;

        if (isAudioFile && rangeHeader) {
          return serveAudioRange(req, res, fullUploadPath, contentType);
        }

        // Normal full-file response
        try {
          const content = readFileSync(fullUploadPath);
          const headers = { 'Content-Type': contentType };
          if (isAudioFile) {
            headers['Accept-Ranges'] = 'bytes';
          }
          headers['Content-Length'] = String(content.length);
          if (req.method === 'HEAD') {
            res.writeHead(200, headers);
            res.end();
          } else {
            res.writeHead(200, headers);
            res.end(content);
          }
        } catch (err) {
          errorResponse(res, 500, 'Error reading file');
        }
        return;
      }
    }

    // Static files
    if (!serveStatic(req, res)) {
      // SPA fallback - serve index.html for non-API, non-file routes
      const indexPath = resolve(WEB_DIR, 'index.html');
      if (existsSync(indexPath)) {
        const content = readFileSync(indexPath);
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(content);
      } else {
        errorResponse(res, 404, 'Not found');
      }
    }
  } catch (err) {
    console.error('[SERVER] Request error:', err);
    errorResponse(res, 500, 'Internal server error');
  }
}

/**
 * Start the server
 */
function start() {
  console.log(`[${config.app.name}] Starting v${config.app.version}...`);

  // Initialize database
  initDatabase();

  // PROFILE-02: seed default theme and backfill existing profiles
  seedDefaultTheme();

  // ADMIN-SEED: create default admin user if none exists
  seedAdminUser();

  // CREATOR-01B: optional, env-flag-guarded promotion of a single dev account.
  // Disabled unless DEV_ADMIN_ENABLED=true AND DEV_ADMIN_USERNAME is set in the
  // gitignored config/.env. Idempotent; result is audit-logged.
  if (config.devAdmin.enabled && config.devAdmin.username) {
    const result = promoteDevAdmin(config.devAdmin.username);
    if (result.promoted) {
      console.log(`[ADMIN-SEED] Promoted dev account "${result.username}" to admin`);
    } else if (result.alreadyAdmin) {
      console.log(`[ADMIN-SEED] Dev account "${result.username}" is already an admin`);
    } else {
      console.log(`[ADMIN-SEED] Dev admin promotion skipped: ${result.reason}`);
    }
  }

  // COMMUNITY-01: seed Nationwide communities and City/Barangay communities
  // derived from existing profile locations (idempotent).
  initCommunities();

  // Create HTTP server
  const server = createServer(handleRequest);

  // Start listening
  server.listen(config.server.port, config.server.host, () => {
    console.log(`[${config.app.name}] Server running at http://${config.server.host}:${config.server.port}`);
    console.log(`[${config.app.name}] Environment: ${config.app.environment}`);
    console.log(`[${config.app.name}] API: http://localhost:${config.server.port}/api/health`);
  });

  // Graceful shutdown
  const shutdown = () => {
    console.log('\n[SERVER] Shutting down...');
    if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    server.close(() => {
      closeDatabase();
      console.log('[SERVER] Goodbye!');
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

// Start the server
start();
