import sprite from '@/public/illustrations/budget.webp'
import house from '@/public/illustrations/house.webp'
import bill from '@/public/illustrations/bill.webp'
import { cn } from '@/lib/utils'

const positions = {
  purse: '0% 0%', savings: '50% 0%', reserve: '100% 0%',
  coffee: '0% 100%', groceries: '50% 100%', income: '100% 100%',
}

export function Illustration({ name, className }: { name: keyof typeof positions | 'house' | 'bill'; className?: string }) {
  if (name === 'house' || name === 'bill') {
    const asset = name === 'house' ? house : bill
    return <span aria-hidden className={cn('block size-11 shrink-0 bg-contain bg-center bg-no-repeat', className)}
      style={{ backgroundImage: `url(${asset.src})` }} />
  }
  return <span aria-hidden className={cn('block size-11 shrink-0 bg-size-[300%_200%] bg-no-repeat', className)}
    style={{ backgroundImage: `url(${sprite.src})`, backgroundPosition: positions[name] }} />
}
