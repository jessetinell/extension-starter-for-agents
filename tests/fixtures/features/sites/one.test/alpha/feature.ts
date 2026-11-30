import type { FeatureMount } from '@/runtime';

const mount: FeatureMount = ({ log }) => log('ONLY_ON_ONE_TEST');

export default mount;
