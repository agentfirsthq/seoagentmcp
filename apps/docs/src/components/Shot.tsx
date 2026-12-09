import useBaseUrl from '@docusaurus/useBaseUrl';
import ThemedImage from '@theme/ThemedImage';
import shots from '../../static/img/shots/shots.json';
import styles from './Shot.module.css';

type Props = { name: keyof typeof shots; alt: string; caption: string };

export default function Shot({ name, alt, caption }: Props) {
  const { width, height } = shots[name];
  const light = useBaseUrl(`/img/shots/${name}-light.webp`);
  const dark = useBaseUrl(`/img/shots/${name}-dark.webp`);
  return (
    <figure className={styles.shot}>
      <div className={styles.frame}>
        <ThemedImage
          sources={{ light, dark }}
          alt={alt}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
        />
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
