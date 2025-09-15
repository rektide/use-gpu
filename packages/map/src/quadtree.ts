import type { LC } from '@use-gpu/live';

const getKey = (x: number, y: number, zoom: number) => (zoom << 20) + (y << 10) + (x << 0);
const parseKey = (v: number) => [v & 0x3FF, (v >> 10) & 0x3FF, (v >> 20) & 0x3FF];

const getUpKey = (x: number, y: number, zoom: number) => getKey(x >> 1, y >> 1, zoom - 1);

export type QuadTreeProps = {
  scale: number,
};

export const QuadTree: LC<QuadTreeProps> = (props: QuadTreeProps) => {
  const {scale} = props;

  const [tree, setTree] = useState(null);

  return null;
};

