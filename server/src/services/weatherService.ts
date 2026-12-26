/**
 * Kashmir Connect CRM - Weather & Snowfall Promotion Service
 * Provides dynamic local weather conditions and triggers high-converting marketing hooks
 */

export interface WeatherAlert {
  destination: string;
  temperature: number;
  condition: string;
  isSnowing: boolean;
  marketingHook: string;
  dataSource: 'SEASONAL_ESTIMATE';
  isLiveTelemetry: false;
}

export class WeatherService {
  
  /**
   * Returns seasonal climate estimates by calendar month.
   * Explicitly tagged as SEASONAL_ESTIMATE (isLiveTelemetry: false) so clients
   * never misrepresent baseline expectations as live weather sensor telemetry.
   */
  public static getPromoAlerts(): WeatherAlert[] {
    const currentMonth = new Date().getMonth(); // 0 = Jan, 11 = Dec
    
    const isWinterMonth = currentMonth === 11 || currentMonth === 0 || currentMonth === 1;
    const isSpringMonth = currentMonth >= 2 && currentMonth <= 4;

    return [
      {
        destination: "Gulmarg",
        temperature: isWinterMonth ? -4 : 12,
        condition: isWinterMonth ? "Typical winter snowfall" : "Typical clear alpine season",
        isSnowing: isWinterMonth,
        marketingHook: isWinterMonth
          ? "Seasonal winter estimate for Gulmarg. Confirm Phase 2 Gondola status with GDA before travel."
          : "Typical alpine meadow season in Gulmarg. Verify current day conditions before Gondola departures.",
        dataSource: "SEASONAL_ESTIMATE",
        isLiveTelemetry: false,
      },
      {
        destination: "Srinagar",
        temperature: isWinterMonth ? 3 : 22,
        condition: isWinterMonth ? "Typical cold morning mist" : "Typical mild valley season",
        isSnowing: false,
        marketingHook: isSpringMonth
          ? "Typical tulip bloom season in Srinagar. Check garden schedules before visiting."
          : "Seasonal climate baseline for Dal and Nigeen Lake excursions.",
        dataSource: "SEASONAL_ESTIMATE",
        isLiveTelemetry: false,
      },
      {
        destination: "Pahalgam",
        temperature: isWinterMonth ? -1 : 18,
        condition: isWinterMonth ? "Typical light snow" : "Typical partly cloudy valley",
        isSnowing: isWinterMonth,
        marketingHook: isWinterMonth
          ? "Seasonal winter estimate for Pahalgam. Check local road accessibility before mountain drives."
          : "Seasonal baseline for Lidder Valley walks and rafting permits.",
        dataSource: "SEASONAL_ESTIMATE",
        isLiveTelemetry: false,
      }
    ];
  }
}
