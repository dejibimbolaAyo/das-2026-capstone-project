// Moved out of docs.html so the page needs no inline script (see securityHeaders.js).
Scalar.createApiReference('#app', {
  url: '/openapi.json',
  // Pre-select the x-user-id header so "Test Request" works straight away.
  authentication: { preferredSecurityScheme: 'UserId' },
});
