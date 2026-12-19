import type { iconLabels } from '@/lib/budget'
import { Car, Fuel, Bike, Plane, TrainFront, Luggage, HeartPulse, Pill, Dumbbell, Scissors, Shirt, PawPrint, Baby, Gift, Heart, Flower2, GraduationCap, BookOpen, Briefcase, Smartphone, Wifi, Laptop, Music, Gamepad2, Palette, Camera, Wrench, Sofa, Wallet, CreditCard, Landmark, Star } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  Apple, Banana, Bean, Beef, Beer, BottleWine, Bus, CakeSlice, Candy, Carrot, ChefHat, ChevronDown, Clapperboard,
  Coffee, Cookie, Croissant, CupSoda, Droplet, Egg, Fish, Grape, House, IceCreamCone, Leaf, Milk, Nut, Pizza,
  ReceiptText, Sandwich, ShoppingBag, ShoppingBasket, Shrimp, Soup, Tag, Utensils, Wheat, Wine, Zap, type LucideIcon,
} from 'lucide-react'
import { SegmentedControl as GlassSegments } from 'glisse'
import { Illustration } from '@/components/ui/illustration'
import { money } from '@/lib/budget'
import { defaultTypes } from '@/lib/receipts'
import { cn } from '@/lib/utils'

export function SegmentedControl<T extends string>({ label, value, options, onChange, disabled }: {
  label: string
  value: T
  options: [T, string][]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return <div className="justify-self-center" inert={disabled} onTouchStart={(event) => event.stopPropagation()}>
    <GlassSegments aria-label={label} aria-disabled={disabled} className="report-period" size="lg" value={value}
      items={options.map(([value, label]) => ({ value, label }))}
      onValueChange={(next) => {
        const option = options.find(([id]) => id === next)
        if (!disabled && option) onChange(option[0])
      }} />
  </div>
}

const categoryIcons: Record<keyof typeof iconLabels, LucideIcon> = {
  food: ShoppingBasket, lunch: Utensils, transport: Bus, subscriptions: ReceiptText,
  leisure: Clapperboard, shopping: ShoppingBag, utilities: Zap, housing: House,
  other: Tag,
  coffee: Coffee,
  pizza: Pizza,
  cake: CakeSlice,
  apple: Apple,
  car: Car,
  fuel: Fuel,
  bike: Bike,
  plane: Plane,
  train: TrainFront,
  travel: Luggage,
  health: HeartPulse,
  pills: Pill,
  sport: Dumbbell,
  beauty: Scissors,
  shirt: Shirt,
  pets: PawPrint,
  baby: Baby,
  gift: Gift,
  heart: Heart,
  flowers: Flower2,
  study: GraduationCap,
  books: BookOpen,
  work: Briefcase,
  phone: Smartphone,
  wifi: Wifi,
  laptop: Laptop,
  music: Music,
  games: Gamepad2,
  art: Palette,
  photo: Camera,
  repair: Wrench,
  sofa: Sofa,
  water: Droplet,
  wallet: Wallet,
  card: CreditCard,
  bank: Landmark,
  star: Star,
}

const foodIcons: Record<string, LucideIcon> = {
  'Ветчина и колбасы': Beef, 'Готовые блюда': ChefHat, Соусы: Droplet, 'Специи и приправы': Leaf,
  'Хлеб и лепёшки': Wheat, 'Мясо и птица': Beef, Сыр: Milk, Молоко: Milk, Овощи: Carrot,
  'Макароны и лапша': Soup, Фрукты: Apple, Яйца: Egg, Рыба: Fish, Творог: Milk, Йогурты: Milk,
  Сметана: Milk, 'Сливочное масло': Milk, Крупы: Wheat, Шоколад: Candy, Вода: Droplet,
  Полуфабрикаты: Utensils, Морепродукты: Shrimp, Ягоды: Grape, Зелень: Leaf, Грибы: Leaf, Орехи: Nut,
  Мука: Wheat, 'Растительное масло': Droplet, Консервы: Bean, Выпечка: Croissant, Конфеты: Candy,
  Печенье: Cookie, Десерты: CakeSlice, Мороженое: IceCreamCone, Чипсы: Sandwich, Сухарики: Wheat,
  'Прочие снеки': Sandwich, Газировка: CupSoda, Соки: Banana, Энергетики: Zap, Чай: Leaf, Кофе: Coffee,
  Кулинария: ChefHat, Фастфуд: Pizza, Пиво: Beer, Вино: Wine, 'Крепкий алкоголь': BottleWine,
}

const foodIconsById = new Map(defaultTypes.map(({ id, name }) => [id, foodIcons[name]]))

export function CategoryIcon({ id, variant = 'budget', className }: {
  id?: string; variant?: 'budget' | 'food'; className?: string
}) {
  const isFood = variant === 'food'
  const Icon = isFood
    ? foodIconsById.get(id ?? '') ?? ShoppingBasket
    : (id && Object.hasOwn(categoryIcons, id) && categoryIcons[id as keyof typeof categoryIcons]) || Tag
  return <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-full bg-expense-surface',
    isFood ? 'size-9' : 'size-11', className)}>
    <Icon className={isFood ? 'size-4' : 'size-5'} />
  </span>
}

const tones = {
  success: 'bg-success-surface text-success', warning: 'bg-warning-surface text-warning',
  error: 'bg-destructive/10 text-destructive', neutral: 'bg-muted text-muted-foreground',
}

export function StatusBadge({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return <span className={cn('inline-block w-fit rounded-full px-2.5 py-1 text-xs font-semibold', tones[tone])}>{children}</span>
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="grid justify-items-center gap-3 p-5 text-center">
    <Illustration name="purse" className="size-20" />
    <p className="text-lg font-bold">{title}</p>
    {children}
  </div>
}

export function MoneySummary({ income, expenses }: { income: number; expenses: number }) {
  return <dl className={cn('grid gap-3', Math.max(money(income).length, money(expenses).length) > 11 ? 'sm:grid-cols-2' : 'grid-cols-2')}>
    <div><dt>Поступления</dt><dd className="wrap-anywhere text-lg font-bold text-success tabular-nums">+{money(income)}</dd></div>
    <div><dt>Расходы</dt><dd className="wrap-anywhere text-lg font-bold text-destructive tabular-nums">−{money(expenses)}</dd></div>
  </dl>
}

export function Disclosure({ title, children, className, animated }: {
  title: ReactNode; children: ReactNode; className?: string; animated?: boolean
}) {
  return <details className={cn(
    '[&[open]>summary>svg]:rotate-180',
    animated && [
      'motion-safe:[interpolate-size:allow-keywords]',
      'motion-safe:[&::details-content]:h-0 motion-safe:[&[open]::details-content]:h-auto',
      'motion-safe:[&::details-content]:overflow-clip motion-safe:[&::details-content]:transition-[height,content-visibility]',
      'motion-safe:[&::details-content]:transition-discrete motion-safe:[&::details-content]:duration-200',
    ],
    className,
  )}>
    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg font-semibold focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
      {title}<ChevronDown className={cn('size-4 shrink-0 text-muted-foreground',
        animated && 'motion-safe:transition-transform motion-safe:duration-200')} aria-hidden />
    </summary>
    <div className="grid min-w-0 gap-3 border-t border-border py-3">{children}</div>
  </details>
}
