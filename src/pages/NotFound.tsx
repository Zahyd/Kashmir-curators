import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { Home, Search, MapPin, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/Logo";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] flex flex-col">
      {/* Header */}
      <div className="p-6 border-b dds-hairline bg-[var(--dds-bg-surface)]">
        <div className="max-w-6xl mx-auto">
          <Link to="/" className="inline-flex items-center">
            <Logo className="h-10 w-auto" />
          </Link>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="text-center max-w-lg space-y-6">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-[var(--dds-accent-saffron-ink)] font-semibold">
            404 · Route Not Found
          </p>

          <h1 className="dds-editorial-title text-4xl sm:text-5xl text-[var(--dds-ink-primary)]">
            This trail is not on our map
          </h1>
          <p className="text-[var(--dds-ink-muted)] text-base leading-relaxed">
            The page you requested has moved or is unavailable. Continue exploring verified packages, boutique houseboats, and Kashmir experiences below.
          </p>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <Link to="/">
              <Button size="lg" className="w-full sm:w-auto h-11 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)]">
                <Home className="h-4 w-4 mr-2" />
                Back to Marketplace
              </Button>
            </Link>
            <Link to="/explore">
              <Button variant="outline" size="lg" className="w-full sm:w-auto h-11 rounded-xl dds-hairline">
                <Search className="h-4 w-4 mr-2" />
                Explore Listings
              </Button>
            </Link>
          </div>

          {/* Quick Links */}
          <div className="border-t pt-8">
            <p className="text-sm text-muted-foreground mb-4">Popular destinations:</p>
            <div className="flex flex-wrap justify-center gap-2">
              {['Srinagar', 'Gulmarg', 'Pahalgam', 'Sonmarg'].map((dest) => (
                <Link
                  key={dest}
                  to={`/packages?destination=${dest}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-muted hover:bg-muted/80 rounded-full text-sm transition-colors"
                >
                  <MapPin className="h-3 w-3" />
                  {dest}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="p-6 text-center text-sm text-muted-foreground">
        <button 
          onClick={() => window.history.back()} 
          className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Go back to previous page
        </button>
      </div>
    </div>
  );
};

export default NotFound;
