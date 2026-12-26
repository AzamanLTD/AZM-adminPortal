/**
 * The five parts of Azaman a business can belong to: the name the app uses,
 * a picture and a colour (styles/desk.css), the same wherever one is shown.
 * Keyed by the business's category on the server.
 */
import { Bed, Car, Flame, Store, Utensils } from '@/components/icons';

/** @type {Record<string, { name: string, icon: any, tone: string, vertical: string }>} */
export const PLACES = {
  FOOD_BEVERAGE: { name: 'Eat', icon: Utensils, tone: 'wait', vertical: 'EAT' },
  RETAIL: { name: 'Shop', icon: Store, tone: 'trade', vertical: 'SHOP' },
  HOSPITALITY: { name: 'Stay', icon: Bed, tone: 'people', vertical: 'STAY' },
  LOGISTICS: { name: 'Ride', icon: Car, tone: 'system', vertical: 'RIDE' },
  FUEL: { name: 'Fuel', icon: Flame, tone: 'growth', vertical: 'FUEL' },
};

/** @param {string | null | undefined} vertical   EAT, SHOP, STAY, RIDE or FUEL */
export const placeOfVertical = (vertical) => Object.values(PLACES).find((p) => p.vertical === vertical) || null;
