/** @type {import('next').NextConfig} */
const nextConfig = {
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      { source: "/ms4", destination: "/ms4/index.html" },
      { source: "/ms4/", destination: "/ms4/index.html" },
      { source: "/district-ops", destination: "/district-ops/index.html" },
      { source: "/district-ops/", destination: "/district-ops/index.html" },
      { source: "/rain-gardens", destination: "/rain-gardens/index.html" },
      { source: "/rain-gardens/", destination: "/rain-gardens/index.html" },
      { source: "/storm-recovery", destination: "/storm-recovery/index.html" },
      { source: "/storm-recovery/", destination: "/storm-recovery/index.html" },
      { source: "/ecoguardian", destination: "/ecoguardian/index.html" },
      { source: "/ecoguardian/", destination: "/ecoguardian/index.html" },
      { source: "/protect-our-bay", destination: "/protect-our-bay/index.html" },
      { source: "/protect-our-bay/", destination: "/protect-our-bay/index.html" },
      { source: "/circle-k", destination: "/circle-k/index.html" },
      { source: "/circle-k/", destination: "/circle-k/index.html" },
      { source: "/raven", destination: "/raven/index.html" },
      { source: "/raven/", destination: "/raven/index.html" },
      { source: "/advocacy/helen-mccall-park", destination: "/advocacy/helen-mccall-park/index.html" },
      { source: "/advocacy/helen-mccall-park/", destination: "/advocacy/helen-mccall-park/index.html" },
      { source: "/", destination: "/legacy/index.html" },
      { source: "/show", destination: "/legacy/show/index.html" },
      { source: "/show/", destination: "/legacy/show/index.html" },
      { source: "/source-library", destination: "/source-library/index.html" },
      { source: "/source-library/", destination: "/source-library/index.html" },
      { source: "/districts", destination: "/districts/index.html" },
      { source: "/districts/", destination: "/districts/index.html" },
      { source: "/districts/:slug", destination: "/districts/:slug/index.html" },
      { source: "/districts/:slug/", destination: "/districts/:slug/index.html" },
      { source: "/act", destination: "/act/index.html" },
      { source: "/act/", destination: "/act/index.html" },
      { source: "/records", destination: "/records/index.html" },
      { source: "/records/", destination: "/records/index.html" },
      { source: "/impact", destination: "/impact/index.html" },
      { source: "/impact/", destination: "/impact/index.html" },
      { source: "/records-privacy", destination: "/records-privacy/index.html" },
      { source: "/records-privacy/", destination: "/records-privacy/index.html" }
    ];
  },
  async redirects() {
    return [
      { source: "/transparency", destination: "/records", permanent: true },
      { source: "/transparency/:path*", destination: "/records/:path*", permanent: true }
    ];
  }
};

export default nextConfig;
