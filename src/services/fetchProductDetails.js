import axios from 'axios';

// Appel l'API RapidAPI "real-time-product-search" pour obtenir les détails d'un produit
export async function fetchProductDetails(productId) {
  const options = {
    method: 'GET',
    url: 'https://real-time-product-search.p.rapidapi.com/product-details-v2',
    params: {
      product_id: productId,
      country: 'us',
      language: 'en'
    },
    headers: {
      'x-rapidapi-key': '698a317864msh37f65eda87384bfp13aaa3jsnb8ce815b7dac',
      'x-rapidapi-host': 'real-time-product-search.p.rapidapi.com'
    }
  };

  try {
    const response = await axios.request(options);
    console.log('API product-details response:', response.data);
    // À adapter selon la structure réelle de la réponse
    return response.data;
  } catch (error) {
    console.error('API product-details error:', error);
    return null;
  }
}
